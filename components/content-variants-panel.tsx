'use client';

import { useCallback, useEffect, useState } from 'react';
import { useEditorT } from '@/components/editor/use-editor-t';

type VariantListItem = {
  id: string;
  slug: string;
  name: string;
  parentId: string | null;
  parentSlug: string | null;
  terminologyInstruction: string | null;
  archivedAt: string | null;
  overrideCount: number;
  glossaryTermCount: number;
  childrenCount: number;
  staleCount: number;
  draftCount: number;
};

type GlossaryTermItem = {
  id: string;
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: 'required' | 'preferred' | 'forbidden';
  caseSensitive: boolean;
  notes: string | null;
  enabled: boolean;
};

type ProjectLang = { code: string; name: string; isSource: boolean };

type GeneratePreview = {
  slug: string;
  name: string;
  totalKeys: number;
  totalPairs: number;
  languages: string[];
};

function slugifyName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function ContentVariantsPanel({ projectId }: { projectId: string }) {
  const t = useEditorT();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [variants, setVariants] = useState<VariantListItem[]>([]);
  const [languages, setLanguages] = useState<ProjectLang[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canTranslate, setCanTranslate] = useState(false);
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Create / Edit state
  const [mode, setMode] = useState<'none' | 'create' | 'edit'>('none');
  const [editingSlug, setEditingSlug] = useState('');
  const [editingId, setEditingId] = useState('');
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [formParentId, setFormParentId] = useState('');
  const [formInstruction, setFormInstruction] = useState('');
  const [saving, setSaving] = useState(false);

  // Glossary rules for edited variant
  const [terms, setTerms] = useState<GlossaryTermItem[]>([]);
  const [termSource, setTermSource] = useState('');
  const [termTarget, setTermTarget] = useState('');
  const [termLang, setTermLang] = useState('');
  const [termKind, setTermKind] = useState<'required' | 'preferred' | 'forbidden'>('required');
  const [termCaseSensitive, setTermCaseSensitive] = useState(false);
  const [termBusy, setTermBusy] = useState(false);

  // Archive / Generate AI drafts state
  const [archivingSlug, setArchivingSlug] = useState<string | null>(null);
  const [previewBusySlug, setPreviewBusySlug] = useState<string | null>(null);
  const [preview, setPreview] = useState<GeneratePreview | null>(null);
  const [startingJob, setStartingJob] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`/api/projects/${projectId}/variants`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.loadFailed'));
      setVariants(data.variants ?? []);
      setLanguages(data.languages ?? []);
      setCanManage(Boolean(data.canManage));
      setCanTranslate(Boolean(data.canTranslate));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t('contentVariants.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadGlossary = useCallback(
    async (slug: string) => {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/variants/${encodeURIComponent(slug)}/glossary`,
          { cache: 'no-store' },
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok) setTerms(data.terms ?? []);
      } catch {
        /* ignore */
      }
    },
    [projectId],
  );

  function openCreate() {
    setErrMsg('');
    setNotice('');
    setMode('create');
    setEditingSlug('');
    setEditingId('');
    setFormName('');
    setFormSlug('');
    setSlugTouched(false);
    setFormParentId('');
    setFormInstruction('');
    setTerms([]);
  }

  function openEdit(v: VariantListItem) {
    setErrMsg('');
    setNotice('');
    setMode('edit');
    setEditingSlug(v.slug);
    setEditingId(v.id);
    setFormName(v.name);
    setFormSlug(v.slug);
    setSlugTouched(true);
    setFormParentId(v.parentId ?? '');
    setFormInstruction(v.terminologyInstruction ?? '');
    setTerms([]);
    void loadGlossary(v.slug);
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrMsg('');
    setNotice('');
    try {
      if (mode === 'create') {
        const res = await fetch(`/api/projects/${projectId}/variants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: formName.trim(),
            slug: formSlug.trim(),
            parentId: formParentId || null,
            terminologyInstruction: formInstruction.trim() || null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t('contentVariants.saveFailed'));
        setNotice(t('contentVariants.createdMsg', { name: formName.trim() }));
        setMode('none');
        await load();
      } else if (mode === 'edit') {
        const res = await fetch(
          `/api/projects/${projectId}/variants/${encodeURIComponent(editingSlug)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: formName.trim(),
              parentId: formParentId || null,
              terminologyInstruction: formInstruction.trim() || null,
            }),
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t('contentVariants.saveFailed'));
        setNotice(t('contentVariants.savedMsg'));
        await load();
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleAddTerm(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSlug || termBusy || !termSource.trim()) return;
    setTermBusy(true);
    setErrMsg('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(editingSlug)}/glossary`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceTerm: termSource.trim(),
            targetTerm: termTarget.trim() || null,
            languageCode: termLang || null,
            kind: termKind,
            caseSensitive: termCaseSensitive,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.glossaryAddFailed'));
      setTermSource('');
      setTermTarget('');
      setTermLang('');
      setTermKind('required');
      setTermCaseSensitive(false);
      await Promise.all([loadGlossary(editingSlug), load()]);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.glossaryAddFailed'));
    } finally {
      setTermBusy(false);
    }
  }

  async function handleRemoveTerm(termId: string) {
    if (!editingSlug || termBusy) return;
    setTermBusy(true);
    setErrMsg('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(editingSlug)}/glossary?termId=${encodeURIComponent(termId)}`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.glossaryRemoveFailed'));
      await Promise.all([loadGlossary(editingSlug), load()]);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.glossaryRemoveFailed'));
    } finally {
      setTermBusy(false);
    }
  }

  async function handleArchive(v: VariantListItem) {
    if (!window.confirm(t('contentVariants.archiveConfirm', { name: v.name }))) return;
    setArchivingSlug(v.slug);
    setErrMsg('');
    setNotice('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(v.slug)}?archive=true`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.archiveFailed'));
      if (editingSlug === v.slug) setMode('none');
      setNotice(t('contentVariants.archivedMsg', { name: v.name }));
      await load();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.archiveFailed'));
    } finally {
      setArchivingSlug(null);
    }
  }

  async function handleGeneratePreview(v: VariantListItem) {
    setPreviewBusySlug(v.slug);
    setErrMsg('');
    setNotice('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(v.slug)}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: true }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.generateFailed'));
      setPreview({
        slug: v.slug,
        name: v.name,
        totalKeys: data.totalKeys ?? 0,
        totalPairs: data.totalPairs ?? 0,
        languages: data.languages ?? [],
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.generateFailed'));
    } finally {
      setPreviewBusySlug(null);
    }
  }

  async function handleGenerateConfirm() {
    if (!preview || startingJob) return;
    setStartingJob(true);
    setErrMsg('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(preview.slug)}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: false }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.generateFailed'));
      setNotice(t('contentVariants.generateStarted', { count: data.itemCount ?? 0 }));
      setPreview(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.generateFailed'));
    } finally {
      setStartingJob(false);
    }
  }

  const rootVariants = variants.filter((v) => v.parentId === null && v.id !== editingId);

  return (
    <div data-testid="content-variants-panel" className="space-y-4">
      <section className="rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lx-ink">{t('contentVariants.title')}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('contentVariants.subtitle')}
            </p>
          </div>
          {canManage && mode === 'none' && (
            <button
              type="button"
              data-testid="new-content-variant-btn"
              onClick={openCreate}
              className="rounded-lg bg-lx-accent px-3.5 py-2 text-sm font-medium text-white hover:opacity-95"
            >
              + {t('contentVariants.newVariant')}
            </button>
          )}
        </div>

        {!canManage && !loading && (
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
            {t('contentVariants.readOnlyHint')}
          </p>
        )}

        {notice && (
          <div
            role="status"
            className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          >
            {notice}
          </div>
        )}
        {errMsg && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200"
          >
            {errMsg}
          </div>
        )}

        {preview && (
          <div
            data-testid="variant-generate-preview"
            className="mt-4 rounded-lg border border-lx-line bg-slate-50 p-4 dark:bg-lx-canvas"
          >
            <h3 className="text-sm font-semibold text-lx-ink">
              {t('contentVariants.generatePreviewTitle', { name: preview.name })}
            </h3>
            {preview.totalPairs > 0 ? (
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                {t('contentVariants.generatePreviewSummary', {
                  keys: preview.totalKeys,
                  pairs: preview.totalPairs,
                  languages: preview.languages.join(', '),
                })}
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {t('contentVariants.generatePreviewEmpty')}
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              {preview.totalPairs > 0 && (
                <button
                  type="button"
                  data-testid="variant-generate-confirm-btn"
                  disabled={startingJob}
                  onClick={() => void handleGenerateConfirm()}
                  className="rounded-lg bg-lx-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {startingJob
                    ? t('contentVariants.generateStarting')
                    : t('contentVariants.generateConfirm')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg border border-lx-line px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
              >
                {t('contentVariants.cancel')}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
            {t('contentVariants.loading')}
          </p>
        ) : loadError ? (
          <p role="alert" className="mt-4 text-sm text-rose-700 dark:text-rose-400">
            {loadError}
          </p>
        ) : variants.length === 0 ? (
          <div className="mt-4 rounded-lg border border-lx-line bg-slate-50 p-4 dark:bg-lx-canvas">
            <p className="text-sm font-medium text-lx-ink">{t('contentVariants.empty')}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {t('contentVariants.emptyHint')}
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-lx-line rounded-lg border border-lx-line">
            {variants.map((v) => (
              <li
                key={v.id}
                data-testid={`content-variant-row-${v.slug}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-lx-ink">{v.name}</span>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700 dark:bg-lx-canvas dark:text-slate-300">
                      {v.slug}
                    </code>
                    {v.parentSlug && (
                      <span className="rounded-full border border-lx-line px-2 py-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {t('contentVariants.parentBadge', { slug: v.parentSlug })}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {t('contentVariants.countsSummary', {
                      overrides: v.overrideCount,
                      drafts: v.draftCount,
                      stale: v.staleCount,
                      terms: v.glossaryTermCount,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canTranslate && (
                    <button
                      type="button"
                      data-testid={`variant-generate-btn-${v.slug}`}
                      disabled={previewBusySlug === v.slug}
                      onClick={() => void handleGeneratePreview(v)}
                      className="rounded-lg border border-lx-line px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                    >
                      {previewBusySlug === v.slug
                        ? t('contentVariants.generatingPreview')
                        : t('contentVariants.generateButton')}
                    </button>
                  )}
                  {canManage && (
                    <>
                      <button
                        type="button"
                        data-testid={`variant-edit-btn-${v.slug}`}
                        onClick={() => openEdit(v)}
                        className="rounded-lg border border-lx-line px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                      >
                        {t('contentVariants.edit')}
                      </button>
                      <button
                        type="button"
                        data-testid={`variant-archive-btn-${v.slug}`}
                        disabled={archivingSlug === v.slug}
                        onClick={() => void handleArchive(v)}
                        className="rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950"
                      >
                        {archivingSlug === v.slug
                          ? t('contentVariants.archiving')
                          : t('contentVariants.archive')}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {mode !== 'none' && canManage && (
        <section
          data-testid="content-variant-form-section"
          className="rounded-xl border border-lx-line bg-white p-4 sm:p-6 dark:bg-lx-surface"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-lx-ink">
              {mode === 'create'
                ? t('contentVariants.createTitle')
                : t('contentVariants.editTitle', { name: formName || editingSlug })}
            </h3>
            <button
              type="button"
              onClick={() => setMode('none')}
              className="text-xs text-slate-600 hover:text-lx-ink dark:text-slate-400"
            >
              {t('contentVariants.close')}
            </button>
          </div>

          <form onSubmit={(e) => void submitForm(e)} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t('contentVariants.nameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFormName(next);
                    if (mode === 'create' && !slugTouched) setFormSlug(slugifyName(next));
                  }}
                  placeholder={t('contentVariants.namePlaceholder')}
                  className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-canvas"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t('contentVariants.slugLabel')}
                </label>
                <input
                  type="text"
                  required
                  disabled={mode === 'edit'}
                  value={formSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setFormSlug(e.target.value);
                  }}
                  placeholder={t('contentVariants.slugPlaceholder')}
                  className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 font-mono text-sm text-lx-ink disabled:opacity-60 dark:bg-lx-canvas"
                />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t('contentVariants.slugHint')}
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t('contentVariants.parentLabel')}
              </label>
              <select
                value={formParentId}
                onChange={(e) => setFormParentId(e.target.value)}
                className="w-full max-w-sm rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-canvas"
              >
                <option value="">{t('contentVariants.parentNone')}</option>
                {rootVariants.map((rv) => (
                  <option key={rv.id} value={rv.id}>
                    {rv.name} ({rv.slug})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t('contentVariants.instructionLabel')}
              </label>
              <textarea
                rows={3}
                value={formInstruction}
                onChange={(e) => setFormInstruction(e.target.value)}
                placeholder={t('contentVariants.instructionPlaceholder')}
                className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-canvas"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving
                  ? mode === 'create'
                    ? t('contentVariants.creating')
                    : t('contentVariants.saving')
                  : mode === 'create'
                    ? t('contentVariants.createSubmit')
                    : t('contentVariants.saveSubmit')}
              </button>
              <button
                type="button"
                onClick={() => setMode('none')}
                className="rounded-lg border border-lx-line px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
              >
                {t('contentVariants.cancel')}
              </button>
            </div>
          </form>

          {mode === 'edit' && (
            <div className="mt-6 border-t border-lx-line pt-5">
              <h4 className="text-sm font-semibold text-lx-ink">
                {t('contentVariants.glossaryTitle')}
              </h4>

              {terms.length === 0 ? (
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                  {t('contentVariants.glossaryEmpty')}
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-lg border border-lx-line">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-lx-line bg-slate-50 text-slate-600 dark:bg-lx-canvas dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">{t('contentVariants.glossarySourceLabel')}</th>
                        <th className="px-3 py-2">{t('contentVariants.glossaryTargetLabel')}</th>
                        <th className="px-3 py-2">{t('contentVariants.glossaryLangLabel')}</th>
                        <th className="px-3 py-2">{t('contentVariants.glossaryKindLabel')}</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-lx-line">
                      {terms.map((term) => (
                        <tr key={term.id}>
                          <td className="px-3 py-2 font-medium text-lx-ink">{term.sourceTerm}</td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                            {term.targetTerm ?? '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                            {term.languageCode ?? t('contentVariants.glossaryLangAll')}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                            {term.kind === 'required'
                              ? t('contentVariants.glossaryKindRequired')
                              : term.kind === 'preferred'
                                ? t('contentVariants.glossaryKindPreferred')
                                : t('contentVariants.glossaryKindForbidden')}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={termBusy}
                              onClick={() => void handleRemoveTerm(term.id)}
                              className="text-rose-700 hover:underline dark:text-rose-400"
                            >
                              {t('contentVariants.glossaryRemove')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <form
                onSubmit={(e) => void handleAddTerm(e)}
                className="mt-3 grid gap-2 sm:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  value={termSource}
                  onChange={(e) => setTermSource(e.target.value)}
                  placeholder={t('contentVariants.glossarySourcePlaceholder')}
                  className="rounded-lg border border-lx-line bg-white px-2.5 py-1.5 text-xs text-lx-ink dark:bg-lx-canvas"
                />
                <input
                  type="text"
                  value={termTarget}
                  onChange={(e) => setTermTarget(e.target.value)}
                  placeholder={t('contentVariants.glossaryTargetPlaceholder')}
                  className="rounded-lg border border-lx-line bg-white px-2.5 py-1.5 text-xs text-lx-ink dark:bg-lx-canvas"
                />
                <select
                  value={termLang}
                  onChange={(e) => setTermLang(e.target.value)}
                  className="rounded-lg border border-lx-line bg-white px-2.5 py-1.5 text-xs text-lx-ink dark:bg-lx-canvas"
                >
                  <option value="">{t('contentVariants.glossaryLangAll')}</option>
                  {languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code}
                    </option>
                  ))}
                </select>
                <select
                  value={termKind}
                  onChange={(e) =>
                    setTermKind(e.target.value as 'required' | 'preferred' | 'forbidden')
                  }
                  className="rounded-lg border border-lx-line bg-white px-2.5 py-1.5 text-xs text-lx-ink dark:bg-lx-canvas"
                >
                  <option value="required">{t('contentVariants.glossaryKindRequired')}</option>
                  <option value="preferred">{t('contentVariants.glossaryKindPreferred')}</option>
                  <option value="forbidden">{t('contentVariants.glossaryKindForbidden')}</option>
                </select>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={termCaseSensitive}
                      onChange={(e) => setTermCaseSensitive(e.target.checked)}
                    />
                    {t('contentVariants.glossaryCaseSensitive')}
                  </label>
                  <button
                    type="submit"
                    disabled={termBusy || !termSource.trim()}
                    className="rounded-lg bg-lx-accent px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {termBusy
                      ? t('contentVariants.glossaryAdding')
                      : t('contentVariants.glossaryAdd')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
