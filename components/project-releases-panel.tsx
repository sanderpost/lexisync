'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Radio } from 'lucide-react';
import { useEditorLocale, useEditorT } from '@/components/editor/use-editor-t';
import { SourceReleasesPanel } from './source-releases-panel';
import {
  PublishHint,
  PublishResultBanner,
  StatusMessage,
  type LastPublish,
  ManifestUrls,
} from './publish-notice';

export type ManifestRow = {
  id: string;
  version: string;
  status: string;
  source: string;
  languages: string[];
  namespaces: string[];
  entryCount: number;
  restoredFromId: string | null;
  actorEmail: string | null;
  publishedAt: string | null;
  createdAt: string;
  error: string | null;
  idempotencyKey?: string;
  variantSlug?: string;
  /** BUG-06: public tag + immutable CDN URLs of this publication's slices. */
  cdnUrls?: {
    language: string;
    namespace: string;
    variantSlug: string;
    tag: string;
    immutable: string;
    contentHash: string;
  }[];
};

export type ComparePayload = {
  a: { id: string; version: string; createdAt: string; entryCount: number };
  b: { id: string; version: string; createdAt: string; entryCount: number };
  summary: { added: number; removed: number; changed: number; unchanged: number };
  added: { namespace: string; identifier: string; languageCode: string; value: string }[];
  removed: { namespace: string; identifier: string; languageCode: string; value: string }[];
  changed: {
    namespace: string;
    identifier: string;
    languageCode: string;
    from: string;
    to: string;
  }[];
};

export type LiveChannel = {
  version: string;
  publishedAt: string;
  entryCount: number;
  cdnUrl: string;
  displayPath: string;
};

/**
 * Derive floating live channels (e.g. production, staging) from publication manifests,
 * excluding versions that are Source Release tags.
 */
export function deriveLiveChannels(
  projectId: string,
  manifests: ManifestRow[],
  sourceReleaseNames: ReadonlySet<string>,
): LiveChannel[] {
  const byVersion = new Map<string, ManifestRow>();
  for (const m of manifests) {
    if (m.status !== 'published') continue;
    if (sourceReleaseNames.has(m.version)) continue;
    const existing = byVersion.get(m.version);
    const ts = new Date(m.publishedAt || m.createdAt).getTime();
    const existingTs = existing
      ? new Date(existing.publishedAt || existing.createdAt).getTime()
      : -1;
    if (!existing || ts > existingTs) {
      byVersion.set(m.version, m);
    }
  }
  return [...byVersion.values()]
    .sort(
      (a, b) =>
        new Date(b.publishedAt || b.createdAt).getTime() -
        new Date(a.publishedAt || a.createdAt).getTime(),
    )
    .map((m) => {
      const sampleLang = m.languages[0] || 'en';
      const sampleNs = m.namespaces[0] || 'common';
      const displayPath = `/cdn/${projectId}/${m.version}/${sampleLang}/${sampleNs}`;
      const cdnUrl = m.cdnUrls?.[0]?.tag || displayPath;
      return {
        version: m.version,
        publishedAt: m.publishedAt || m.createdAt,
        entryCount: m.entryCount,
        cdnUrl,
        displayPath,
      };
    });
}

/** Host callbacks: the route owns the busy flag, messages and CDN banner. */
export type ReleaseActions = {
  setBusy: (busy: boolean) => void;
  setError: (error: string) => void;
  setMsg: (msg: string) => void;
  /** A rollback or publish succeeded; `body` is the publish result for the CDN banner. */
  onRestored: (body: LastPublish) => void;
};

/**
 * Publication manifests, rollback to CDN and diff of two publications.
 * State lives in the hook; the section below only renders it.
 */
export function useReleases(projectId: string, host: ReleaseActions) {
  const t = useEditorT();
  const actions = useRef(host);
  actions.current = host;
  const [manifests, setManifests] = useState<ManifestRow[]>([]);
  const [manifestsLoading, setManifestsLoading] = useState(false);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [compare, setCompare] = useState<ComparePayload | null>(null);

  const loadManifests = useCallback(async () => {
    setManifestsLoading(true);
    try {
      const res = await fetch(
        `/api/publish?projectId=${encodeURIComponent(projectId)}&manifests=1&limit=40`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { manifests: ManifestRow[] };
      setManifests(data.manifests || []);
      setCompareA((prev) => prev || data.manifests?.[1]?.id || data.manifests?.[0]?.id || '');
      setCompareB((prev) => prev || data.manifests?.[0]?.id || '');
    } finally {
      setManifestsLoading(false);
    }
  }, [projectId]);

  async function rollbackManifest(manifestId: string, versionTag: string) {
    const ok = window.confirm(t('releasesTab.restoreCdnConfirm', { version: versionTag }));
    if (!ok) return;
    actions.current.setBusy(true);
    actions.current.setError('');
    actions.current.setMsg('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rollback',
          manifestId,
          targetVersion: versionTag,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || t('releasesTab.rollbackFailed'));
      actions.current.setMsg(
        t('releasesTab.restoredMsg', {
          version: body.version,
          id: body.manifestId?.slice(0, 8) ?? '',
          count: body.entryCount ?? 0,
        }),
      );
      actions.current.onRestored(body);
      await loadManifests();
    } catch (e) {
      actions.current.setError(e instanceof Error ? e.message : t('releasesTab.rollbackFailed'));
    } finally {
      actions.current.setBusy(false);
    }
  }

  async function runCompare() {
    if (!compareA || !compareB) return;
    actions.current.setBusy(true);
    actions.current.setError('');
    try {
      const res = await fetch(
        `/api/publish?projectId=${encodeURIComponent(projectId)}&compareA=${encodeURIComponent(compareA)}&compareB=${encodeURIComponent(compareB)}`,
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || t('releasesTab.compareFailed'));
      setCompare(body as ComparePayload);
    } catch (e) {
      actions.current.setError(e instanceof Error ? e.message : t('releasesTab.compareFailed'));
    } finally {
      actions.current.setBusy(false);
    }
  }

  return {
    manifests,
    manifestsLoading,
    compareA,
    setCompareA,
    compareB,
    setCompareB,
    compare,
    loadManifests,
    rollbackManifest,
    runCompare,
  };
}

export type Releases = ReturnType<typeof useReleases>;

/** Section 1: Live floating channels (production, staging, develop, …). */
export function LiveChannelsSection({
  projectId,
  channels,
  busy,
  onPublishChannel,
}: {
  projectId: string;
  channels: LiveChannel[];
  busy: boolean;
  onPublishChannel: (version: string) => Promise<void>;
}) {
  const t = useEditorT();
  const locale = useEditorLocale();
  const [newOpen, setNewOpen] = useState(false);
  const [channelInput, setChannelInput] = useState('');
  const [publishingVersion, setPublishingVersion] = useState<string | null>(null);
  const [copiedVersion, setCopiedVersion] = useState<string | null>(null);

  async function handlePublish(version: string) {
    const clean = version.trim();
    if (!clean) return;
    setPublishingVersion(clean);
    try {
      await onPublishChannel(clean);
      setNewOpen(false);
      setChannelInput('');
    } finally {
      setPublishingVersion(null);
    }
  }

  async function handleCopy(version: string, url: string) {
    const full =
      url.startsWith('http') || typeof window === 'undefined' || !window.location?.origin
        ? url
        : `${window.location.origin}${url}`;
    try {
      await navigator.clipboard.writeText(full);
      setCopiedVersion(version);
      setTimeout(() => setCopiedVersion((cur) => (cur === version ? null : cur)), 1800);
    } catch {
      // Ignore if clipboard unavailable
    }
  }

  return (
    <section
      data-testid="live-channels-section"
      data-project={projectId}
      className="mb-8 rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold text-lx-ink">
            <Radio
              size={16}
              aria-hidden="true"
              className="text-emerald-600 dark:text-emerald-400"
            />
            {t('releasesTab.channelsTitle')}
          </h2>
          <p className="text-sm text-lx-ink-muted">{t('releasesTab.channelsSubtitle')}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          data-testid="new-channel-toggle"
          onClick={() => setNewOpen((v) => !v)}
          className="rounded-lg bg-lx-accent px-3.5 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
        >
          {t('releasesTab.newChannelBtn')}
        </button>
      </div>

      {newOpen && (
        <form
          data-testid="new-channel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handlePublish(channelInput);
          }}
          className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-lx-line bg-lx-canvas p-3"
        >
          <input
            type="text"
            required
            value={channelInput}
            onChange={(e) => setChannelInput(e.target.value)}
            placeholder={t('releasesTab.newChannelPlaceholder')}
            className="min-w-[14rem] flex-1 rounded-lg border border-lx-line bg-white px-3 py-1.5 font-mono text-sm text-lx-ink dark:bg-lx-surface-subtle"
          />
          <button
            type="submit"
            disabled={busy || !channelInput.trim()}
            className="rounded-lg bg-lx-accent px-3.5 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
          >
            {publishingVersion === channelInput.trim()
              ? t('releasesTab.channelPublishing')
              : t('releasesTab.newChannelSubmit')}
          </button>
        </form>
      )}

      {channels.length === 0 ? (
        <p className="text-sm text-lx-ink-muted">{t('releasesTab.channelEmpty')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {channels.map((ch) => (
            <div
              key={ch.version}
              data-testid={`live-channel-${ch.version}`}
              className="flex flex-col justify-between gap-3 rounded-xl border border-lx-line bg-lx-canvas p-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-lx-ink">{ch.version}</span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {t('releasesTab.channelLive')}
                  </span>
                </div>
                <p className="text-xs text-lx-ink-muted">
                  {t('releasesTab.channelEntries', { count: ch.entryCount })} ·{' '}
                  {t('releasesTab.channelLastPublished', {
                    date: new Date(ch.publishedAt).toLocaleString(locale),
                  })}
                </p>
                <div className="flex items-center gap-1.5">
                  <code
                    title={ch.cdnUrl}
                    className="min-w-0 flex-1 truncate rounded border border-lx-line bg-white px-2 py-0.5 font-mono text-[11px] text-lx-ink dark:bg-lx-surface"
                  >
                    {ch.displayPath}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(ch.version, ch.cdnUrl)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-lx-line px-1.5 py-0.5 text-[11px] text-lx-ink hover:bg-lx-surface-hover"
                  >
                    {copiedVersion === ch.version ? (
                      <>
                        <Check size={11} aria-hidden="true" />
                        {t('sourceReleases.copiedUrl')}
                      </>
                    ) : (
                      <>
                        <Copy size={11} aria-hidden="true" />
                        {t('sourceReleases.copyUrl')}
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  data-testid={`publish-channel-${ch.version}`}
                  onClick={() => void handlePublish(ch.version)}
                  className="rounded-lg bg-lx-accent px-3 py-1.5 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                >
                  {publishingVersion === ch.version
                    ? t('releasesTab.channelPublishing')
                    : t('releasesTab.channelPublish')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Section 3: Publication history & Diff. */
export function ReleasesSection({ releases, busy }: { releases: Releases; busy: boolean }) {
  const t = useEditorT();
  const locale = useEditorLocale();
  const {
    manifests,
    manifestsLoading,
    compareA,
    setCompareA,
    compareB,
    setCompareB,
    compare,
    loadManifests,
    rollbackManifest,
    runCompare,
  } = releases;
  const [openUrls, setOpenUrls] = useState<string | null>(null);
  return (
    <div data-testid="publication-history-section" className="space-y-6">
      <h2 className="text-base font-semibold text-lx-ink">{t('releasesTab.historyTitle')}</h2>

      <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface">
        <h3 className="mb-1 font-semibold text-lx-ink">{t('releasesTab.rollbackHowTitle')}</h3>
        <p className="mb-3 max-w-3xl text-sm text-lx-ink-muted">
          {t('releasesTab.rollbackHowBody')}
        </p>
        <p className="text-xs text-lx-ink-muted">{t('releasesTab.rollbackHowFoot')}</p>
      </section>

      <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-lx-ink">{t('releasesTab.manifestsTitle')}</h3>
            <p className="text-sm text-lx-ink-muted">{t('releasesTab.manifestsSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => void loadManifests()}
            disabled={manifestsLoading}
            className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink hover:bg-lx-surface-hover disabled:opacity-50"
          >
            {manifestsLoading ? t('releasesTab.loading') : t('releasesTab.refresh')}
          </button>
        </div>

        {manifests.length === 0 ? (
          <p className="text-sm text-lx-ink-muted">{t('releasesTab.noManifests')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-lx-line text-xs uppercase text-lx-ink-muted">
                  <th className="py-2 pr-3">{t('releasesTab.colWhen')}</th>
                  <th className="py-2 pr-3">{t('releasesTab.colVersion')}</th>
                  <th className="py-2 pr-3">{t('releasesTab.colStatus')}</th>
                  <th className="py-2 pr-3">{t('releasesTab.colEntries')}</th>
                  <th className="py-2 pr-3">{t('releasesTab.colSource')}</th>
                  <th className="py-2 pr-3">{t('releasesTab.colActor')}</th>
                  <th className="py-2 text-right">{t('releasesTab.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lx-line">
                {manifests.map((m) => {
                  const urlsOpen = openUrls === m.id;
                  const hasUrls = Boolean(m.cdnUrls && m.cdnUrls.length > 0);
                  return (
                    <Fragment key={m.id}>
                      <tr>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-lx-ink-muted">
                          {new Date(m.publishedAt || m.createdAt).toLocaleString(locale)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs font-medium text-lx-ink">
                          {m.version}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                              m.status === 'published'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : m.status === 'failed'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-lx-surface-subtle text-lx-ink'
                            }`}
                          >
                            {m.status === 'published'
                              ? t('releasesTab.statusPublished')
                              : m.status === 'failed'
                                ? t('releasesTab.statusFailed')
                                : m.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-lx-ink">{m.entryCount}</td>
                        <td className="py-2.5 pr-3 text-xs text-lx-ink-muted">
                          {m.source === 'rollback'
                            ? t('releasesTab.sourceRollback')
                            : t('releasesTab.sourcePublish')}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-lx-ink-muted">
                          {m.actorEmail || '—'}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCompareA(m.id)}
                              className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink hover:bg-lx-surface-hover"
                            >
                              {t('releasesTab.useAsA')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setCompareB(m.id)}
                              className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink hover:bg-lx-surface-hover"
                            >
                              {t('releasesTab.useAsB')}
                            </button>
                            {m.status === 'published' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void rollbackManifest(m.id, m.version)}
                                className="rounded border border-lx-line px-2 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover disabled:opacity-50"
                              >
                                {t('releasesTab.restoreCdn')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {hasUrls && m.status === 'published' && (
                        <tr>
                          <td colSpan={7} className="pb-3 pt-0">
                            <ManifestUrls
                              manifest={m}
                              open={urlsOpen}
                              onToggle={() => setOpenUrls(urlsOpen ? null : m.id)}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface">
        <h3 className="mb-1 font-semibold text-lx-ink">{t('releasesTab.diffTitle')}</h3>
        <p className="mb-4 text-sm text-lx-ink-muted">{t('releasesTab.diffSubtitle')}</p>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-lx-ink-muted">
              {t('releasesTab.manifestA')}
            </label>
            <select
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
              className="rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink dark:bg-lx-surface-subtle"
            >
              <option value="">—</option>
              {manifests.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.version} · {new Date(m.createdAt).toLocaleString(locale)} ({m.entryCount})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-lx-ink-muted">
              {t('releasesTab.manifestB')}
            </label>
            <select
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
              className="rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink dark:bg-lx-surface-subtle"
            >
              <option value="">—</option>
              {manifests.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.version} · {new Date(m.createdAt).toLocaleString(locale)} ({m.entryCount})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={busy || !compareA || !compareB}
            onClick={() => void runCompare()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
          >
            {t('releasesTab.compareBtn')}
          </button>
        </div>

        {compare && (
          <div className="space-y-4 border-t border-lx-line pt-4">
            <div className="flex flex-wrap gap-3 text-sm">
              <span className="rounded bg-amber-50 px-2.5 py-1 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                {t('releasesTab.diffChangedSummary', { count: compare.summary.changed })}
              </span>
              <span className="rounded bg-emerald-50 px-2.5 py-1 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
                {t('releasesTab.diffAddedSummary', { count: compare.summary.added })}
              </span>
              <span className="rounded bg-red-50 px-2.5 py-1 text-red-900 dark:bg-red-950/60 dark:text-red-300">
                {t('releasesTab.diffRemovedSummary', { count: compare.summary.removed })}
              </span>
              <span className="rounded bg-lx-surface-subtle px-2.5 py-1 text-lx-ink">
                {t('releasesTab.diffUnchangedSummary', { count: compare.summary.unchanged })}
              </span>
            </div>
            {compare.changed.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-medium text-lx-ink">
                  {t('releasesTab.diffChangedHeading', { count: compare.changed.length })}
                </h4>
                <ul className="max-h-60 space-y-2 overflow-y-auto text-xs">
                  {compare.changed.map((c, i) => (
                    <li
                      key={`${c.namespace}.${c.identifier}.${c.languageCode}.${i}`}
                      className="rounded border border-lx-line bg-lx-canvas p-2"
                    >
                      <p className="font-mono text-lx-ink">
                        {c.namespace}.{c.identifier}{' '}
                        <span className="text-lx-ink-muted">[{c.languageCode}]</span>
                      </p>
                      <p className="mt-1 text-red-700 line-through dark:text-red-400">
                        {c.from || '∅'}
                      </p>
                      <p className="text-emerald-800 dark:text-emerald-300">{c.to || '∅'}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {compare.added.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-medium text-lx-ink">
                  {t('releasesTab.diffAddedHeading')}
                </h4>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-lx-ink-muted">
                  {compare.added.map((c, i) => (
                    <li key={`a-${i}`} className="font-mono">
                      + {c.namespace}.{c.identifier} [{c.languageCode}]: {c.value.slice(0, 80)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {compare.removed.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-medium text-lx-ink">
                  {t('releasesTab.diffRemovedHeading')}
                </h4>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-lx-ink-muted">
                  {compare.removed.map((c, i) => (
                    <li key={`r-${i}`} className="font-mono">
                      − {c.namespace}.{c.identifier} [{c.languageCode}]: {c.value.slice(0, 80)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/** Editor v2 route `/projects/:id/releases`: Git-style Channels + Source Releases + History. */
export function ProjectReleasesPanel({ projectId }: { projectId: string }) {
  const t = useEditorT();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [lastPublish, setLastPublish] = useState<LastPublish | null>(null);
  const [sourceReleaseNames, setSourceReleaseNames] = useState<string[]>([]);

  const releases = useReleases(projectId, {
    setBusy,
    setError,
    setMsg,
    onRestored: setLastPublish,
  });
  const { loadManifests } = releases;
  useEffect(() => {
    void loadManifests();
  }, [loadManifests]);

  const releaseNameSet = useMemo(() => new Set(sourceReleaseNames), [sourceReleaseNames]);
  const liveChannels = useMemo(
    () => deriveLiveChannels(projectId, releases.manifests, releaseNameSet),
    [projectId, releases.manifests, releaseNameSet],
  );

  const handlePublishChannel = useCallback(
    async (version: string) => {
      setBusy(true);
      setError('');
      setMsg('');
      try {
        const res = await fetch('/api/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId, version }),
        });
        const body = (await res.json().catch(() => ({}))) as LastPublish;
        if (!res.ok) throw new Error(body.error || t('releasesTab.channelPublishFailed'));
        setMsg(
          body.unchanged
            ? t('publishUnchanged', { version })
            : t('releasesTab.channelPublishedMsg', { version }),
        );
        setLastPublish(body);
        await loadManifests();
      } catch (e) {
        setError(e instanceof Error ? e.message : t('releasesTab.channelPublishFailed'));
      } finally {
        setBusy(false);
      }
    },
    [projectId, t, loadManifests],
  );

  return (
    <div data-testid="releases-panel" className="w-full">
      <PublishHint />
      <PublishResultBanner projectId={projectId} lastPublish={lastPublish} />
      <StatusMessage msg={msg} error={error} />
      <LiveChannelsSection
        projectId={projectId}
        channels={liveChannels}
        busy={busy}
        onPublishChannel={handlePublishChannel}
      />
      <SourceReleasesPanel
        projectId={projectId}
        busy={busy}
        setBusy={setBusy}
        setMsg={setMsg}
        setError={setError}
        onReleasesLoaded={setSourceReleaseNames}
        onPublished={(body) => {
          setLastPublish(body);
          void loadManifests();
        }}
      />
      <ReleasesSection releases={releases} busy={busy} />
    </div>
  );
}
