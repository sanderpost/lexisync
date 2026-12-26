'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GitBranch, Lock, Tag } from 'lucide-react';
import { useEditorLocale, useEditorT } from '@/components/editor/use-editor-t';
import type { LastPublish } from './publish-notice';

export type SourceReleaseRow = {
  id: string;
  name: string;
  status: 'open' | 'frozen' | 'archived' | string;
  frozenAt: string | null;
  basedOn: { id: string; name: string } | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  keyCount: number;
  pinCount: number;
  latestPublishedAt: string | null;
};

export type ReleaseTreeNode = {
  release: SourceReleaseRow;
  depth: number;
};

/**
 * Order releases into a flat depth-first lineage tree using `basedOn.id`.
 * Handles missing parents and guards against cycles.
 */
export function buildReleaseTree(releases: SourceReleaseRow[]): ReleaseTreeNode[] {
  const byId = new Map(releases.map((r) => [r.id, r]));
  const children = new Map<string, SourceReleaseRow[]>();
  const roots: SourceReleaseRow[] = [];

  for (const r of releases) {
    const parentId = r.basedOn?.id;
    if (parentId && parentId !== r.id && byId.has(parentId)) {
      const list = children.get(parentId) ?? [];
      list.push(r);
      children.set(parentId, list);
    } else {
      roots.push(r);
    }
  }

  const out: ReleaseTreeNode[] = [];
  const visited = new Set<string>();

  function walk(node: SourceReleaseRow, depth: number) {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    out.push({ release: node, depth });
    for (const child of children.get(node.id) ?? []) {
      walk(child, Math.min(depth + 1, 4));
    }
  }

  for (const root of roots) walk(root, 0);
  // Any cycle nodes not reachable from roots still appear at depth 0.
  for (const r of releases) {
    if (!visited.has(r.id)) walk(r, 0);
  }
  return out;
}

type Props = {
  projectId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setMsg: (msg: string) => void;
  setError: (error: string) => void;
  onPublished: (body: LastPublish) => void;
  onReleasesLoaded?: (names: string[]) => void;
};

function formatDate(iso: string, locale: string): string {
  try {
    return new Date(iso).toLocaleString(locale);
  } catch {
    return iso;
  }
}

function statusBadgeClass(status: string): string {
  if (status === 'open') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (status === 'frozen') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300';
  }
  return 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300';
}

function statusDotClass(status: string): string {
  if (status === 'open') return 'bg-emerald-500';
  if (status === 'frozen') return 'bg-sky-500';
  return 'bg-slate-400';
}

export function SourceReleasesPanel({
  projectId,
  busy,
  setBusy,
  setMsg,
  setError,
  onPublished,
  onReleasesLoaded,
}: Props) {
  const t = useEditorT();
  const locale = useEditorLocale();

  const [releases, setReleases] = useState<SourceReleaseRow[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [defaultNamespace, setDefaultNamespace] = useState('common');
  const [canPublish, setCanPublish] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishingName, setPublishingName] = useState<string | null>(null);

  // Create release modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBasedOn, setNewBasedOn] = useState('');
  const [freezePrevious, setFreezePrevious] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  // Freeze confirmation modal state
  const [freezeTarget, setFreezeTarget] = useState<SourceReleaseRow | null>(null);
  const [freezing, setFreezing] = useState(false);
  const [freezeErr, setFreezeErr] = useState('');

  const loadReleases = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/releases`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || t('sourceReleases.loadFailed'));
      }
      const data = (await res.json()) as {
        canPublish?: boolean;
        languages?: string[];
        defaultNamespace?: string;
        releases?: SourceReleaseRow[];
      };
      const rows = data.releases ?? [];
      setCanPublish(Boolean(data.canPublish));
      setLanguages(data.languages ?? []);
      setDefaultNamespace(data.defaultNamespace || 'common');
      setReleases(rows);
      onReleasesLoaded?.(rows.map((r) => r.name));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t('sourceReleases.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, t, onReleasesLoaded]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const treeNodes = useMemo(() => buildReleaseTree(releases), [releases]);

  function statusLabel(status: string): string {
    if (status === 'open') return t('sourceReleases.statusOpen');
    if (status === 'frozen') return t('sourceReleases.statusFrozen');
    return t('sourceReleases.statusArchived');
  }

  function previewUrlFor(releaseName: string): string {
    const sampleLang = languages[0] || 'en';
    const path = `/cdn/${projectId}/${releaseName}/preview/${sampleLang}/${defaultNamespace}`;
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${path}`;
    }
    return path;
  }

  async function handleCopyPreview(release: SourceReleaseRow) {
    const url = previewUrlFor(release.name);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(release.id);
      setTimeout(() => setCopiedId((cur) => (cur === release.id ? null : cur)), 1800);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr('');
    setCreating(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/releases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          basedOn: newBasedOn || undefined,
          freezePrevious,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t('sourceReleases.createFailed'));
      const createdName = body.release?.name || newName.trim();
      setCreateOpen(false);
      setNewName('');
      setNewBasedOn('');
      setFreezePrevious(true);
      setError('');
      setMsg(t('sourceReleases.createdMsg', { name: createdName }));
      await loadReleases();
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : t('sourceReleases.createFailed'));
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmFreeze() {
    if (!freezeTarget) return;
    setFreezeErr('');
    setFreezing(true);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(freezeTarget.name)}/freeze`,
        { method: 'POST' },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t('sourceReleases.freezeFailed'));
      const count = typeof body.pinned === 'number' ? body.pinned : (body.release?.pinCount ?? 0);
      setError('');
      setMsg(t('sourceReleases.frozenMsg', { name: freezeTarget.name, count }));
      setFreezeTarget(null);
      await loadReleases();
    } catch (err) {
      setFreezeErr(err instanceof Error ? err.message : t('sourceReleases.freezeFailed'));
    } finally {
      setFreezing(false);
    }
  }

  async function handlePublishRelease(releaseName: string) {
    setBusy(true);
    setPublishingName(releaseName);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version: releaseName }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t('sourceReleases.publishFailed'));
      setMsg(
        (body as LastPublish).unchanged
          ? t('publishUnchanged', { version: releaseName })
          : t('sourceReleases.publishedMsg', { name: releaseName }),
      );
      onPublished(body as LastPublish);
      await loadReleases();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sourceReleases.publishFailed'));
    } finally {
      setPublishingName(null);
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="source-releases-panel"
      className="mb-8 rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold text-lx-ink">
            <GitBranch size={16} aria-hidden="true" className="text-lx-ink-muted" />
            {t('sourceReleases.title')}
          </h2>
          <p className="text-sm text-lx-ink-muted">{t('sourceReleases.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadReleases()}
            className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink hover:bg-lx-surface-hover disabled:opacity-50"
          >
            {loading ? t('sourceReleases.loading') : t('sourceReleases.refresh')}
          </button>
          {canPublish && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCreateErr('');
                setCreateOpen(true);
              }}
              data-testid="new-source-release-btn"
              className="rounded-lg bg-lx-accent px-3.5 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {t('sourceReleases.newRelease')}
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {loadError}
        </p>
      )}

      {loading && !releases.length ? (
        <p className="text-sm text-lx-ink-muted">{t('sourceReleases.loading')}</p>
      ) : !releases.length ? (
        <div className="rounded-xl border border-dashed border-lx-line bg-lx-canvas p-6 text-center">
          <h3 className="text-sm font-semibold text-lx-ink">{t('sourceReleases.emptyTitle')}</h3>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-lx-ink-muted">
            {t('sourceReleases.emptyBody')}
          </p>
          {canPublish && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCreateErr('');
                setCreateOpen(true);
              }}
              className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {t('sourceReleases.newRelease')}
            </button>
          )}
        </div>
      ) : (
        <ol
          data-testid="source-releases-tree"
          className="relative space-y-3 border-l-2 border-lx-line pl-4"
        >
          {treeNodes.map(({ release: r, depth }) => {
            const isPublishing = publishingName === r.name;
            const showPreview = r.status === 'open' || r.status === 'frozen';
            const previewPath = `/cdn/${projectId}/${r.name}/preview/${languages[0] || 'en'}/${defaultNamespace}`;
            const editorHref = `/projects/${encodeURIComponent(projectId)}/translations?release=${encodeURIComponent(r.name)}`;
            return (
              <li
                key={r.id}
                data-testid={`source-release-node-${r.name}`}
                data-depth={depth}
                style={depth > 0 ? { marginLeft: `${depth * 1.25}rem` } : undefined}
                className="relative rounded-xl border border-lx-line bg-lx-canvas p-3.5 transition-colors hover:border-lx-line-strong"
              >
                <span
                  aria-hidden="true"
                  className={`absolute -left-[1.375rem] top-5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-lx-surface ${statusDotClass(r.status)}`}
                />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === 'frozen' ? (
                        <Lock
                          size={14}
                          aria-hidden="true"
                          className="text-sky-600 dark:text-sky-400"
                        />
                      ) : (
                        <Tag
                          size={14}
                          aria-hidden="true"
                          className="text-emerald-600 dark:text-emerald-400"
                        />
                      )}
                      <span className="font-mono text-sm font-semibold text-lx-ink">{r.name}</span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(r.status)}`}
                      >
                        {statusLabel(r.status)}
                      </span>
                      <span className="text-xs text-lx-ink-muted">
                        {r.basedOn
                          ? t('sourceReleases.basedOnLabel', { name: r.basedOn.name })
                          : t('sourceReleases.lineageRoot')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-lx-ink-muted">
                      <span>{t('sourceReleases.keysCount', { count: r.keyCount })}</span>
                      {r.pinCount > 0 && (
                        <span>{t('sourceReleases.pinsCount', { count: r.pinCount })}</span>
                      )}
                      <span>
                        {t('sourceReleases.createdAt', { date: formatDate(r.createdAt, locale) })}
                      </span>
                      {r.frozenAt && (
                        <span>
                          {t('sourceReleases.frozenAt', { date: formatDate(r.frozenAt, locale) })}
                        </span>
                      )}
                      <span>
                        {r.latestPublishedAt
                          ? `${t('sourceReleases.colLastPublish')}: ${formatDate(r.latestPublishedAt, locale)}`
                          : t('sourceReleases.notPublished')}
                      </span>
                    </div>

                    {showPreview && (
                      <div className="flex max-w-xl items-center gap-1.5 text-[11px] text-lx-ink-muted">
                        <span className="shrink-0">{t('sourceReleases.previewLabel')}</span>
                        <code
                          className="truncate rounded border border-lx-line bg-white px-1.5 py-0.5 font-mono text-lx-ink dark:bg-lx-surface"
                          title={previewPath}
                        >
                          {previewPath}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyPreview(r)}
                          className="shrink-0 rounded border border-lx-line px-1.5 py-0.5 text-[11px] text-lx-ink hover:bg-lx-surface-hover"
                        >
                          {copiedId === r.id
                            ? t('sourceReleases.copiedUrl')
                            : t('sourceReleases.copyUrl')}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.status === 'frozen' && (
                      <Link
                        href={editorHref}
                        data-testid={`edit-hotfix-${r.name}`}
                        className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
                      >
                        {t('sourceReleases.editHotfix')}
                      </Link>
                    )}
                    {r.status === 'open' && (
                      <Link
                        href={editorHref}
                        data-testid={`open-release-editor-${r.name}`}
                        className="rounded-lg border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover dark:bg-lx-surface"
                      >
                        {t('sourceReleases.openInEditor')}
                      </Link>
                    )}
                    {canPublish && r.status === 'open' && (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`freeze-release-${r.name}`}
                        onClick={() => {
                          setFreezeErr('');
                          setFreezeTarget(r);
                        }}
                        className="rounded-lg border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-lx-surface-hover disabled:opacity-50 dark:bg-lx-surface"
                      >
                        {t('sourceReleases.freeze')}
                      </button>
                    )}
                    {canPublish && (r.status === 'open' || r.status === 'frozen') && (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`publish-release-${r.name}`}
                        onClick={() => void handlePublishRelease(r.name)}
                        className="rounded-lg bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                      >
                        {isPublishing
                          ? t('sourceReleases.publishing')
                          : t('sourceReleases.publish')}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* Create release modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('sourceReleases.createTitle')}
        >
          <div className="w-full max-w-md rounded-xl border border-lx-line bg-white p-5 shadow-xl dark:bg-lx-surface">
            <h3 className="text-base font-semibold text-lx-ink">
              {t('sourceReleases.createTitle')}
            </h3>
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-lx-ink">
                  {t('sourceReleases.createNameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('sourceReleases.createNamePlaceholder')}
                  className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 font-mono text-sm text-lx-ink dark:bg-lx-surface-subtle"
                />
                <p className="mt-1 text-xs text-lx-ink-muted">
                  {t('sourceReleases.createNameHint')}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-lx-ink">
                  {t('sourceReleases.createBasedOnLabel')}
                </label>
                <select
                  value={newBasedOn}
                  onChange={(e) => setNewBasedOn(e.target.value)}
                  className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-surface-subtle"
                >
                  <option value="">{t('sourceReleases.createBasedOnNone')}</option>
                  {releases.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} ({statusLabel(r.status)})
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-start gap-2.5 text-sm text-lx-ink">
                <input
                  type="checkbox"
                  checked={freezePrevious}
                  onChange={(e) => setFreezePrevious(e.target.checked)}
                  className="mt-0.5 rounded border-lx-line"
                />
                <span>
                  <span className="block font-medium">
                    {t('sourceReleases.createFreezePrevLabel')}
                  </span>
                  <span className="block text-xs text-lx-ink-muted">
                    {t('sourceReleases.createFreezePrevHint')}
                  </span>
                </span>
              </label>
              {createErr && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {createErr}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink hover:bg-lx-surface-hover"
                >
                  {t('sourceReleases.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="rounded-lg bg-lx-accent px-4 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                >
                  {creating ? t('sourceReleases.creating') : t('sourceReleases.createSubmit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Freeze confirmation modal */}
      {freezeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('sourceReleases.freezeTitle', { name: freezeTarget.name })}
        >
          <div className="w-full max-w-md rounded-xl border border-lx-line bg-white p-5 shadow-xl dark:bg-lx-surface">
            <h3 className="text-base font-semibold text-lx-ink">
              {t('sourceReleases.freezeTitle', { name: freezeTarget.name })}
            </h3>
            <p className="mt-2 text-sm text-lx-ink-muted">
              {t('sourceReleases.freezeBody', { name: freezeTarget.name })}
            </p>
            {freezeErr && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {freezeErr}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={freezing}
                onClick={() => setFreezeTarget(null)}
                className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink hover:bg-lx-surface-hover"
              >
                {t('sourceReleases.cancel')}
              </button>
              <button
                type="button"
                disabled={freezing}
                onClick={() => void handleConfirmFreeze()}
                className="rounded-lg bg-lx-accent px-4 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
              >
                {freezing ? t('sourceReleases.freezing') : t('sourceReleases.freezeConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
