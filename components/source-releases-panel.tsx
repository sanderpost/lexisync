'use client';

import { useCallback, useEffect, useState } from 'react';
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

export type SourceReleasePinRow = {
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  value: string;
  translationRevisionId: string | null;
  updatedAt: string;
};

type Props = {
  projectId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setMsg: (msg: string) => void;
  setError: (error: string) => void;
  onPublished: (body: LastPublish) => void;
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

export function SourceReleasesPanel({
  projectId,
  busy,
  setBusy,
  setMsg,
  setError,
  onPublished,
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

  // Hotfix pins drawer/modal state
  const [pinsTarget, setPinsTarget] = useState<SourceReleaseRow | null>(null);
  const [pins, setPins] = useState<SourceReleasePinRow[]>([]);
  const [pinsTotal, setPinsTotal] = useState(0);
  const [pinsLoading, setPinsLoading] = useState(false);
  const [pinsError, setPinsError] = useState('');
  const [pinsSearch, setPinsSearch] = useState('');
  const [pinsLang, setPinsLang] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingPinKey, setSavingPinKey] = useState<string | null>(null);
  const [savedPinKey, setSavedPinKey] = useState<string | null>(null);
  const [pinRowError, setPinRowError] = useState<Record<string, string>>({});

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
      setCanPublish(Boolean(data.canPublish));
      setLanguages(data.languages ?? []);
      setDefaultNamespace(data.defaultNamespace || 'common');
      setReleases(data.releases ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t('sourceReleases.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const loadPins = useCallback(
    async (releaseName: string, search: string, lang: string) => {
      setPinsLoading(true);
      setPinsError('');
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (lang) params.set('languageCode', lang);
        params.set('limit', '100');
        const qs = params.toString();
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(releaseName)}/pins${qs ? `?${qs}` : ''}`,
        );
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || t('sourceReleases.pinsLoadFailed'));
        const rows = (body.pins ?? []) as SourceReleasePinRow[];
        setPins(rows);
        setPinsTotal(typeof body.total === 'number' ? body.total : rows.length);
        setDraftValues((prev) => {
          const next: Record<string, string> = { ...prev };
          for (const p of rows) {
            const k = `${p.keyId}:${p.languageCode}`;
            if (!(k in next)) next[k] = p.value;
          }
          return next;
        });
      } catch (e) {
        setPinsError(e instanceof Error ? e.message : t('sourceReleases.pinsLoadFailed'));
      } finally {
        setPinsLoading(false);
      }
    },
    [projectId, t],
  );

  useEffect(() => {
    if (!pinsTarget) return;
    const timer = setTimeout(() => {
      void loadPins(pinsTarget.name, pinsSearch, pinsLang);
    }, 180);
    return () => clearTimeout(timer);
  }, [pinsTarget, pinsSearch, pinsLang, loadPins]);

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

  function openPinsDrawer(release: SourceReleaseRow) {
    setPinsTarget(release);
    setPins([]);
    setPinsTotal(0);
    setPinsSearch('');
    setPinsLang('');
    setDraftValues({});
    setPinRowError({});
    setSavedPinKey(null);
    setPinsError('');
  }

  async function handleSavePin(pin: SourceReleasePinRow) {
    if (!pinsTarget) return;
    const rowKey = `${pin.keyId}:${pin.languageCode}`;
    const nextValue = draftValues[rowKey] ?? pin.value;
    setSavingPinKey(rowKey);
    setPinRowError((prev) => ({ ...prev, [rowKey]: '' }));
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(pinsTarget.name)}/pins`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            keyId: pin.keyId,
            languageCode: pin.languageCode,
            value: nextValue,
          }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t('sourceReleases.pinsSaveFailed'));
      setPins((prev) =>
        prev.map((p) =>
          p.keyId === pin.keyId && p.languageCode === pin.languageCode
            ? { ...p, value: nextValue, updatedAt: body.pin?.updatedAt ?? p.updatedAt }
            : p,
        ),
      );
      setSavedPinKey(rowKey);
      setTimeout(() => setSavedPinKey((cur) => (cur === rowKey ? null : cur)), 2000);
      await loadReleases();
    } catch (err) {
      setPinRowError((prev) => ({
        ...prev,
        [rowKey]: err instanceof Error ? err.message : t('sourceReleases.pinsSaveFailed'),
      }));
    } finally {
      setSavingPinKey(null);
    }
  }

  return (
    <section
      data-testid="source-releases-panel"
      className="mb-6 rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold text-lx-ink">{t('sourceReleases.title')}</h2>
          <p className="text-sm text-lx-ink-muted">{t('sourceReleases.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadReleases()}
            className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-lx-ink hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-lx-surface-hover"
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
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead>
              <tr className="border-b border-lx-line text-xs uppercase tracking-wide text-lx-ink-muted">
                <th className="py-2 pr-3 font-medium">{t('sourceReleases.colRelease')}</th>
                <th className="py-2 pr-3 font-medium">{t('sourceReleases.colStatus')}</th>
                <th className="py-2 pr-3 font-medium">{t('sourceReleases.colCounts')}</th>
                <th className="py-2 pr-3 font-medium">{t('sourceReleases.colDates')}</th>
                <th className="py-2 pr-3 font-medium">{t('sourceReleases.colLastPublish')}</th>
                <th className="py-2 text-right font-medium">{t('sourceReleases.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-lx-line">
              {releases.map((r) => {
                const isPublishing = publishingName === r.name;
                const showPreview = r.status === 'open' || r.status === 'frozen';
                const previewPath = `/cdn/${projectId}/${r.name}/preview/${languages[0] || 'en'}/${defaultNamespace}`;
                return (
                  <tr key={r.id} className="align-top">
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-lx-ink">
                          {r.name}
                        </span>
                        {r.basedOn && (
                          <span className="text-xs text-lx-ink-muted">
                            {t('sourceReleases.basedOnLabel', { name: r.basedOn.name })}
                          </span>
                        )}
                      </div>
                      {showPreview && (
                        <div className="mt-1.5 flex max-w-md items-center gap-1.5 text-[11px] text-lx-ink-muted">
                          <span className="shrink-0">{t('sourceReleases.previewLabel')}</span>
                          <code
                            className="truncate rounded border border-lx-line bg-lx-canvas px-1.5 py-0.5 font-mono text-lx-ink"
                            title={previewPath}
                          >
                            {previewPath}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyPreview(r)}
                            className="shrink-0 rounded border border-lx-line px-1.5 py-0.5 text-[11px] font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                          >
                            {copiedId === r.id
                              ? t('sourceReleases.copiedUrl')
                              : t('sourceReleases.copyUrl')}
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(r.status)}`}
                      >
                        {statusLabel(r.status)}
                      </span>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-xs text-lx-ink">
                      <div>{t('sourceReleases.keysCount', { count: r.keyCount })}</div>
                      <div className="text-lx-ink-muted">
                        {t('sourceReleases.pinsCount', { count: r.pinCount })}
                      </div>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-xs text-lx-ink-muted">
                      <div>
                        {t('sourceReleases.createdAt', {
                          date: formatDate(r.createdAt, locale),
                        })}
                      </div>
                      {r.frozenAt && (
                        <div>
                          {t('sourceReleases.frozenAt', {
                            date: formatDate(r.frozenAt, locale),
                          })}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-xs text-lx-ink-muted">
                      {r.latestPublishedAt
                        ? formatDate(r.latestPublishedAt, locale)
                        : t('sourceReleases.notPublished')}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canPublish && r.status !== 'archived' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePublishRelease(r.name)}
                            className="rounded-lg bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                          >
                            {isPublishing
                              ? t('sourceReleases.publishing')
                              : t('sourceReleases.publish')}
                          </button>
                        )}
                        {canPublish && r.status === 'open' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setFreezeErr('');
                              setFreezeTarget(r);
                            }}
                            className="rounded-lg border border-lx-line px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-lx-surface-hover"
                          >
                            {t('sourceReleases.freeze')}
                          </button>
                        )}
                        {r.status === 'frozen' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openPinsDrawer(r)}
                            className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/50"
                          >
                            {t('sourceReleases.hotfixPins')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create release modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 dark:bg-slate-950/70"
          role="dialog"
          aria-modal="true"
          data-testid="create-release-dialog"
        >
          <div className="w-full max-w-md rounded-xl border border-lx-line bg-white p-6 shadow-xl dark:bg-lx-surface">
            <h3 className="text-base font-semibold text-lx-ink">
              {t('sourceReleases.createTitle')}
            </h3>
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-lx-ink">
                  {t('sourceReleases.createNameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('sourceReleases.createNamePlaceholder')}
                  className="mt-1 w-full rounded-lg border border-lx-line bg-lx-canvas px-3 py-2 font-mono text-sm text-lx-ink focus:border-lx-accent focus:outline-none"
                />
                <p className="mt-1 text-xs text-lx-ink-muted">
                  {t('sourceReleases.createNameHint')}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-lx-ink">
                  {t('sourceReleases.createBasedOnLabel')}
                </label>
                <select
                  value={newBasedOn}
                  onChange={(e) => setNewBasedOn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-lx-line bg-lx-canvas px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none"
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
                  <span className="font-medium">{t('sourceReleases.createFreezePrevLabel')}</span>
                  <span className="mt-0.5 block text-xs text-lx-ink-muted">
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
                  className="rounded-lg border border-lx-line px-3.5 py-1.5 text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                >
                  {t('sourceReleases.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="rounded-lg bg-lx-accent px-3.5 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 dark:bg-slate-950/70"
          role="dialog"
          aria-modal="true"
          data-testid="freeze-release-dialog"
        >
          <div className="w-full max-w-md rounded-xl border border-lx-line bg-white p-6 shadow-xl dark:bg-lx-surface">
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
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={freezing}
                onClick={() => setFreezeTarget(null)}
                className="rounded-lg border border-lx-line px-3.5 py-1.5 text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
              >
                {t('sourceReleases.cancel')}
              </button>
              <button
                type="button"
                disabled={freezing}
                onClick={() => void handleConfirmFreeze()}
                className="rounded-lg bg-lx-accent px-3.5 py-1.5 text-sm font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
              >
                {freezing ? t('sourceReleases.freezing') : t('sourceReleases.freezeConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hotfix pins modal/drawer */}
      {pinsTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 dark:bg-slate-950/70"
          role="dialog"
          aria-modal="true"
          data-testid="hotfix-pins-dialog"
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-lx-line bg-white shadow-xl dark:bg-lx-surface">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-lx-line p-5">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-lx-ink">
                  {t('sourceReleases.pinsTitle', { name: pinsTarget.name })}
                </h3>
                <p className="mt-0.5 text-xs text-lx-ink-muted">
                  {t('sourceReleases.pinsSubtitle')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {canPublish && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePublishRelease(pinsTarget.name)}
                    className="rounded-lg bg-lx-accent px-3 py-1.5 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                  >
                    {publishingName === pinsTarget.name
                      ? t('sourceReleases.publishing')
                      : t('sourceReleases.pinsRepublish', { name: pinsTarget.name })}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPinsTarget(null)}
                  className="rounded-lg border border-lx-line px-3 py-1.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                >
                  {t('sourceReleases.close')}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-lx-line bg-lx-canvas px-5 py-3">
              <input
                type="search"
                value={pinsSearch}
                onChange={(e) => setPinsSearch(e.target.value)}
                placeholder={t('sourceReleases.pinsSearchPlaceholder')}
                className="min-w-[14rem] flex-1 rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink focus:border-lx-accent focus:outline-none dark:bg-lx-surface"
              />
              <select
                value={pinsLang}
                onChange={(e) => setPinsLang(e.target.value)}
                className="rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink focus:border-lx-accent focus:outline-none dark:bg-lx-surface"
              >
                <option value="">{t('sourceReleases.pinsAllLanguages')}</option>
                {languages.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            {!canPublish && (
              <p className="border-b border-lx-line bg-amber-50 px-5 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                {t('sourceReleases.pinsReadOnly')}
              </p>
            )}

            <div className="flex-1 overflow-y-auto p-5">
              {pinsError && (
                <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {pinsError}
                </p>
              )}

              {pinsLoading ? (
                <p className="text-sm text-lx-ink-muted">{t('sourceReleases.pinsLoading')}</p>
              ) : !pins.length ? (
                <p className="text-sm text-lx-ink-muted">{t('sourceReleases.pinsEmpty')}</p>
              ) : (
                <div className="space-y-3">
                  {pins.map((p) => {
                    const rowKey = `${p.keyId}:${p.languageCode}`;
                    const draft = draftValues[rowKey] ?? p.value;
                    const dirty = draft !== p.value;
                    const saving = savingPinKey === rowKey;
                    const saved = savedPinKey === rowKey;
                    const rowErr = pinRowError[rowKey];
                    return (
                      <div
                        key={rowKey}
                        className="rounded-lg border border-lx-line bg-lx-canvas p-3"
                      >
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-mono text-xs text-lx-ink">
                            <span>
                              {p.namespace}.{p.identifier}
                            </span>
                            <span className="rounded border border-lx-line bg-white px-1.5 py-0.5 text-[11px] font-semibold uppercase text-lx-ink-muted dark:bg-lx-surface">
                              {p.languageCode}
                            </span>
                          </div>
                          {canPublish && (
                            <div className="flex items-center gap-2">
                              {saved && (
                                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-300">
                                  {t('sourceReleases.pinsSaved')}
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={!dirty || saving}
                                onClick={() => void handleSavePin(p)}
                                className="rounded-md bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-40"
                              >
                                {saving
                                  ? t('sourceReleases.pinsSaving')
                                  : t('sourceReleases.pinsSave')}
                              </button>
                            </div>
                          )}
                        </div>
                        <textarea
                          rows={2}
                          readOnly={!canPublish}
                          value={draft}
                          onChange={(e) =>
                            setDraftValues((prev) => ({ ...prev, [rowKey]: e.target.value }))
                          }
                          className="w-full rounded-md border border-lx-line bg-white px-2.5 py-1.5 text-sm text-lx-ink focus:border-lx-accent focus:outline-none dark:bg-lx-surface"
                        />
                        {rowErr && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-300">{rowErr}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-lx-line bg-lx-canvas px-5 py-3 text-xs text-lx-ink-muted">
              <span>
                {t('sourceReleases.pinsCountSummary', {
                  shown: pins.length,
                  total: pinsTotal,
                })}
              </span>
              {canPublish && (
                <span>{t('sourceReleases.pinsRepublishHint', { name: pinsTarget.name })}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
