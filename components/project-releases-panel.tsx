'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

/** Host callbacks: the route owns the busy flag, messages and CDN banner. */
export type ReleaseActions = {
  setBusy: (busy: boolean) => void;
  setError: (error: string) => void;
  setMsg: (msg: string) => void;
  /** A rollback succeeded; `body` is the publish result for the CDN banner. */
  onRestored: (body: LastPublish) => void;
};

/**
 * Publication manifests, rollback to CDN and diff of two publications.
 * State lives in the hook; the section below only renders it.
 */
export function useReleases(projectId: string, host: ReleaseActions) {
  const { t } = useTranslation('dashboard');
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
    const ok = window.confirm(
      t('editor.restoreCdnConfirm', {
        defaultValue:
          'Restore CDN version "{{version}}" from this publication manifest?\n\n• Working-copy translations are NOT changed\n• CDN is rewritten from frozen snapshots\n• Apps on that version tag will serve the restored catalog',
        version: versionTag,
      }),
    );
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
      if (!res.ok) throw new Error(body.error || 'Rollback failed');
      actions.current.setMsg(
        `CDN “${body.version}” restored from manifest ${body.manifestId?.slice(0, 8)}… (${body.entryCount} entries)`,
      );
      actions.current.onRestored(body);
      await loadManifests();
    } catch (e) {
      actions.current.setError(e instanceof Error ? e.message : 'Rollback failed');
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
      if (!res.ok) throw new Error(body.error || 'Compare failed');
      setCompare(body as ComparePayload);
    } catch (e) {
      actions.current.setError(e instanceof Error ? e.message : 'Compare failed');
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

/** The Releases & history section. */
export function ReleasesSection({ releases, busy }: { releases: Releases; busy: boolean }) {
  const { t } = useTranslation('dashboard');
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
    <div className="space-y-8">
      <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
        <h2 className="mb-1 font-semibold text-lx-ink">
          {t('editor.rollbackHowTitle', { defaultValue: 'How rollback works' })}
        </h2>
        <p className="mb-3 max-w-3xl text-sm text-lx-ink-muted">
          {t('editor.rollbackHowBody', {
            defaultValue:
              'Each publish freezes a PublicationManifest: exact values + revision IDs. Restore to CDN rewrites only the published CDN tag from those snapshots. Your editor working copy stays as-is — apps on that version tag get the old catalog back.',
          })}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('editor.rollbackHowFoot', {
            defaultValue:
              'Working-copy undo is separate: open a key’s history → Restore revision (creates a new revision with origin restore).',
          })}
        </p>
      </section>

      <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-lx-ink">
              {t('editor.manifestsTitle', { defaultValue: 'Publication manifests' })}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('editor.manifestsSub', { defaultValue: 'Every publish / rollback attempt.' })}
            </p>
          </div>
          <button
            type="button"
            disabled={manifestsLoading || busy}
            onClick={() => void loadManifests()}
            className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200"
          >
            {manifestsLoading
              ? t('editor.loadingShort', { defaultValue: 'Loading…' })
              : t('editor.refresh', { defaultValue: 'Refresh' })}
          </button>
        </div>
        {manifestsLoading && !manifests.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('editor.loadingManifests', { defaultValue: 'Loading manifests…' })}
          </p>
        ) : !manifests.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('editor.noManifests', {
              defaultValue: 'No manifests yet — publish once to create the first freeze.',
            })}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="pb-2 font-medium">
                    {t('editor.col.when', { defaultValue: 'When' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.version', { defaultValue: 'Version' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.status', { defaultValue: 'Status' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.source', { defaultValue: 'Source' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.entries', { defaultValue: 'Entries' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.who', { defaultValue: 'Who' })}
                  </th>
                  <th className="pb-2 font-medium">
                    {t('editor.col.actions', { defaultValue: 'Actions' })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {manifests.map((m) => (
                  <Fragment key={m.id}>
                    <tr className="border-t border-slate-100 dark:border-lx-line align-top">
                      <td className="whitespace-nowrap py-2 text-xs text-lx-ink-muted">
                        {new Date(m.publishedAt || m.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 font-mono text-xs">
                        {m.version}
                        <ManifestUrls
                          manifest={m}
                          open={openUrls === m.id}
                          onToggle={() => setOpenUrls((cur) => (cur === m.id ? null : m.id))}
                        />
                        {m.restoredFromId ? (
                          <span className="mt-0.5 block text-[10px] text-amber-700 dark:text-amber-300">
                            {t('editor.rollback', { defaultValue: 'rollback' })}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            m.status === 'published'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : m.status === 'failed'
                                ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                                : 'bg-slate-100 dark:bg-lx-surface-subtle text-lx-ink-muted'
                          }`}
                        >
                          {m.status}
                        </span>
                        {m.error ? (
                          <span className="mt-1 block max-w-[12rem] text-[10px] text-red-600 dark:text-red-300">
                            {m.error}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 text-xs capitalize text-lx-ink-muted">{m.source}</td>
                      <td className="py-2 text-xs">{m.entryCount}</td>
                      <td className="break-all py-2 text-xs text-slate-500 dark:text-slate-400">
                        {m.actorEmail || '—'}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            disabled={busy || m.status !== 'published'}
                            onClick={() => void rollbackManifest(m.id, m.version)}
                            className="rounded border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-xs text-amber-900 dark:text-amber-200 disabled:opacity-40"
                            title="Rewrite CDN tag from this frozen snapshot"
                          >
                            Restore to CDN
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareA(m.id)}
                            className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink-muted"
                          >
                            Use as A
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareB(m.id)}
                            className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink-muted"
                          >
                            Use as B
                          </button>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
        <h2 className="mb-1 font-semibold text-lx-ink">Diff two publications</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          Compare frozen catalogs (not the live editor). B is typically the newer publish.
        </p>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-500 dark:text-slate-400">
            {t('editor.diffALabel', { defaultValue: 'Manifest A (older)' })}
            <select
              className="mt-1 block max-w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 font-mono text-xs sm:min-w-[16rem]"
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
            >
              <option value="" disabled>
                {t('editor.diffPickA', { defaultValue: 'Select manifest A' })}
              </option>
              {manifests.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.version} · {new Date(m.createdAt).toLocaleString()} · {m.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-500 dark:text-slate-400">
            {t('editor.diffBLabel', { defaultValue: 'Manifest B (newer)' })}
            <select
              className="mt-1 block max-w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-2 py-2 font-mono text-xs sm:min-w-[16rem]"
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
            >
              <option value="" disabled>
                {t('editor.diffPickB', { defaultValue: 'Select manifest B' })}
              </option>
              {manifests.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.version} · {new Date(m.createdAt).toLocaleString()} · {m.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !compareA || !compareB || compareA === compareB}
            onClick={() => void runCompare()}
            className="rounded-lg bg-lx-accent hover:bg-lx-accent-hover px-4 py-2 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            Compare
          </button>
        </div>
        {compare && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 text-sm">
              <span className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 text-emerald-800 dark:text-emerald-300">
                +{compare.summary.added} added
              </span>
              <span className="rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-1 text-red-800 dark:text-red-300">
                −{compare.summary.removed} removed
              </span>
              <span className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-1 text-amber-900 dark:text-amber-200">
                ~{compare.summary.changed} changed
              </span>
              <span className="rounded-lg bg-slate-100 dark:bg-lx-surface-subtle px-3 py-1 text-lx-ink-muted">
                {compare.summary.unchanged} unchanged
              </span>
            </div>
            {compare.changed.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
                  Changed
                </h3>
                <ul className="max-h-64 space-y-2 overflow-y-auto text-xs">
                  {compare.changed.map((c, i) => (
                    <li
                      key={`${c.namespace}-${c.identifier}-${c.languageCode}-${i}`}
                      className="rounded-lg border border-slate-100 dark:border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-2"
                    >
                      <p className="font-mono text-slate-700 dark:text-slate-200">
                        {c.namespace}.{c.identifier}{' '}
                        <span className="text-slate-600 dark:text-slate-300">
                          [{c.languageCode}]
                        </span>
                      </p>
                      <p className="mt-1 text-red-700/90 line-through">{c.from || '∅'}</p>
                      <p className="text-emerald-800 dark:text-emerald-300">{c.to || '∅'}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {compare.added.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
                  Added in B
                </h3>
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
                <h3 className="mb-2 text-sm font-medium text-slate-800 dark:text-lx-ink">
                  Removed in B
                </h3>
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

/** Editor v2 route `/projects/:id/releases`: the section with its own state. */
export function ProjectReleasesPanel({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [lastPublish, setLastPublish] = useState<LastPublish | null>(null);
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
  return (
    <div data-testid="releases-panel" className="w-full">
      <PublishHint />
      <PublishResultBanner projectId={projectId} lastPublish={lastPublish} />
      <StatusMessage msg={msg} error={error} />
      <SourceReleasesPanel
        projectId={projectId}
        busy={busy}
        setBusy={setBusy}
        setMsg={setMsg}
        setError={setError}
        onPublished={(body) => {
          setLastPublish(body);
          void loadManifests();
        }}
      />
      <ReleasesSection releases={releases} busy={busy} />
    </div>
  );
}
