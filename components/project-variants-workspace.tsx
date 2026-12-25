'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Layers, Plus } from 'lucide-react';
import { useEditorT } from '@/components/editor/use-editor-t';
import { ContentVariantGrid } from '@/components/editor/content-variant-grid';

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
};

type ProjectLang = { code: string; name: string; isSource: boolean };

type GeneratePreview = {
  totalKeys: number;
  totalPairs: number;
  languages: string[];
};

type SubTab = 'overrides' | 'terminology' | 'settings';

const SUB_TABS: readonly SubTab[] = ['overrides', 'terminology', 'settings'];

function slugifyName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

const CARD = 'rounded-xl border border-lx-line bg-white p-4 sm:p-5 dark:bg-lx-surface';
const INPUT =
  'w-full min-w-0 rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-canvas';
const LABEL = 'mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300';
const BTN_PRIMARY =
  'rounded-lg bg-lx-accent px-3.5 py-2 text-sm font-medium text-lx-accent-ink hover:opacity-95 disabled:opacity-50';
const BTN_SECONDARY =
  'rounded-lg border border-lx-line px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover';
const PILL =
  'inline-flex items-center gap-1 rounded-full border border-lx-line px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300';

function CopyField({ label, value, testId }: { label: string; value: string; testId: string }) {
  const t = useEditorT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0">
      <span className={LABEL}>{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <code
          data-testid={testId}
          className="min-w-0 flex-1 break-all rounded-lg border border-lx-line bg-slate-50 px-3 py-2 text-xs text-lx-ink dark:bg-lx-canvas"
        >
          {value}
        </code>
        <button
          type="button"
          className={BTN_SECONDARY}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(value)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
              .catch(() => undefined);
          }}
        >
          {copied ? t('contentVariants.copied') : t('contentVariants.copy')}
        </button>
      </div>
    </div>
  );
}

/**
 * UI-10: dedicated project "Variants" tab. Left: Base + Content variants with their
 * inheritance chain and summary pills. Right: the selected variant workspace with
 * Overrides / Terminology & AI / Settings & CDN sub-tabs.
 */
export function ProjectVariantsWorkspace({ projectId }: { projectId: string }) {
  const t = useEditorT();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [variants, setVariants] = useState<VariantListItem[]>([]);
  const [languages, setLanguages] = useState<ProjectLang[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canTranslate, setCanTranslate] = useState(false);
  const [missingCounts, setMissingCounts] = useState<Record<string, number>>({});
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('overrides');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [gridRefresh, setGridRefresh] = useState(0);

  // Create form
  const [creating, setCreating] = useState(false);
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [formParentId, setFormParentId] = useState('');
  const [formInstruction, setFormInstruction] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/projects/' + projectId + '/variants', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.loadFailed'));
      const list: VariantListItem[] = data.variants ?? [];
      setVariants(list);
      setLanguages(data.languages ?? []);
      setCanManage(Boolean(data.canManage));
      setCanTranslate(Boolean(data.canTranslate));
      // Missing-override suggestions per variant (advisory quality report).
      const counts = await Promise.all(
        list.map(async (v) => {
          try {
            const q = await fetch(
              '/api/projects/' + projectId + '/variants/' + encodeURIComponent(v.slug) + '/quality',
              { cache: 'no-store' },
            );
            if (!q.ok) return [v.slug, 0] as const;
            const report = await q.json().catch(() => ({}));
            const n =
              typeof report.summary?.missingCount === 'number'
                ? report.summary.missingCount
                : Array.isArray(report.missingOverrides)
                  ? report.missingOverrides.length
                  : 0;
            return [v.slug, n] as const;
          } catch {
            return [v.slug, 0] as const;
          }
        }),
      );
      setMissingCounts(Object.fromEntries(counts));
      return list;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t('contentVariants.loadFailed'));
      return [];
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    void load().then((list) => {
      const wanted = new URLSearchParams(window.location.search).get('variant');
      if (wanted && list.some((v) => v.slug === wanted)) setSelectedSlug(wanted);
    });
  }, [load]);

  const selected = useMemo(
    () => variants.find((v) => v.slug === selectedSlug) ?? null,
    [variants, selectedSlug],
  );

  // Keep a valid selection: default to the first variant.
  useEffect(() => {
    if (loading) return;
    if (selectedSlug && !variants.some((v) => v.slug === selectedSlug)) {
      setSelectedSlug(variants[0]?.slug ?? null);
    } else if (!selectedSlug && variants.length > 0 && !creating) {
      setSelectedSlug(variants[0].slug);
    }
  }, [loading, variants, selectedSlug, creating]);

  function selectVariant(slug: string) {
    setSelectedSlug(slug);
    setCreating(false);
    setNotice('');
    setErrMsg('');
    const url = new URL(window.location.href);
    url.searchParams.set('variant', slug);
    window.history.replaceState(window.history.state, '', url.toString());
  }

  function openCreate() {
    setCreating(true);
    setFormName('');
    setFormSlug('');
    setSlugTouched(false);
    setFormParentId('');
    setFormInstruction('');
    setErrMsg('');
    setNotice('');
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrMsg('');
    try {
      const res = await fetch('/api/projects/' + projectId + '/variants', {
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
      setCreating(false);
      await load();
      setSelectedSlug(formSlug.trim());
      setSubTab('terminology');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t('contentVariants.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const rootVariants = variants.filter((v) => v.parentId === null);
  // Roots first, each followed by its children, so the chain reads top-down.
  const orderedVariants = rootVariants.flatMap((root) => [
    root,
    ...variants.filter((v) => v.parentId === root.id),
  ]);
  const orphans = variants.filter((v) => !orderedVariants.includes(v));
  orderedVariants.push(...orphans);
  const baseLabel = t('contentVariants.switcherBase');

  function chain(v: VariantListItem): string[] {
    return v.parentSlug ? [baseLabel, v.parentSlug, v.slug] : [baseLabel, v.slug];
  }

  const summaryPills = (v: VariantListItem) => (
    <span className="mt-1.5 flex flex-wrap gap-1">
      <span className={PILL}>{t('contentVariants.pillOverrides', { count: v.overrideCount })}</span>
      <span
        className={
          v.draftCount > 0
            ? 'inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200'
            : PILL
        }
      >
        {t('contentVariants.pillDrafts', { count: v.draftCount })}
      </span>
      <span
        className={
          v.staleCount > 0
            ? 'inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-950 dark:text-rose-200'
            : PILL
        }
      >
        {t('contentVariants.pillStale', { count: v.staleCount })}
      </span>
      <span className={PILL}>
        {t('contentVariants.pillMissing', { count: missingCounts[v.slug] ?? 0 })}
      </span>
      <span className={PILL}>{t('contentVariants.pillTerms', { count: v.glossaryTermCount })}</span>
    </span>
  );

  const inheritancePath = (parts: string[], testId?: string) => (
    <span
      data-testid={testId}
      className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs text-slate-500 dark:text-slate-400"
    >
      {parts.map((p, i) => (
        <span key={p + i} className="inline-flex items-center gap-0.5">
          {i > 0 && <ChevronRight size={12} aria-hidden="true" className="shrink-0" />}
          <span className={i === parts.length - 1 ? 'font-medium text-lx-ink' : ''}>{p}</span>
        </span>
      ))}
    </span>
  );

  return (
    <div data-testid="variants-workspace" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-lx-ink">{t('contentVariants.title')}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t('contentVariants.subtitle')}
          </p>
        </div>
        {canManage && !creating && (
          <button
            type="button"
            data-testid="new-content-variant-btn"
            onClick={openCreate}
            className={'inline-flex items-center gap-1 ' + BTN_PRIMARY}
          >
            <Plus size={16} aria-hidden="true" />
            {t('contentVariants.newVariantShort')}
          </button>
        )}
      </div>

      {!canManage && !loading && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {t('contentVariants.readOnlyHint')}
        </p>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}
      {errMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200"
        >
          {errMsg}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('contentVariants.loading')}</p>
      ) : loadError ? (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
          {loadError}
        </p>
      ) : variants.length === 0 && !creating ? (
        <section
          data-testid="variants-empty-state"
          className={CARD + ' flex flex-col items-start gap-3'}
        >
          <Layers size={24} aria-hidden="true" className="text-lx-accent" />
          <p className="text-base font-medium text-lx-ink">{t('contentVariants.empty')}</p>
          <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            {t('contentVariants.emptyExplain')}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {inheritancePath([baseLabel, 'tickets', 'acme'])}
          </p>
          {canManage && (
            <button
              type="button"
              data-testid="empty-new-content-variant-btn"
              onClick={openCreate}
              className={'inline-flex items-center gap-1 ' + BTN_PRIMARY}
            >
              <Plus size={16} aria-hidden="true" />
              {t('contentVariants.newVariantShort')}
            </button>
          )}
        </section>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <aside
            aria-label={t('contentVariants.overviewLabel')}
            data-testid="variants-overview"
            className={CARD + ' min-w-0 self-start'}
          >
            <div
              data-testid="variants-base-root"
              className="flex items-center gap-2 rounded-lg border border-lx-line bg-slate-50 px-3 py-2 dark:bg-lx-canvas"
            >
              <Layers size={16} aria-hidden="true" className="shrink-0 text-slate-500" />
              <span className="text-sm font-semibold text-lx-ink">{baseLabel}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t('contentVariants.baseRootHint')}
              </span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {orderedVariants.map((v) => {
                const isSel = !creating && v.slug === selectedSlug;
                return (
                  <li key={v.id} className={v.parentSlug ? 'ml-4' : 'ml-1'}>
                    <button
                      type="button"
                      data-testid={'variant-overview-' + v.slug}
                      aria-pressed={isSel}
                      onClick={() => selectVariant(v.slug)}
                      className={
                        'block w-full min-w-0 rounded-lg border px-3 py-2 text-left transition-colors ' +
                        (isSel
                          ? 'border-lx-accent bg-slate-50 dark:bg-lx-surface-hover'
                          : 'border-lx-line hover:bg-slate-50 dark:hover:bg-lx-surface-hover')
                      }
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-lx-ink">{v.name}</span>
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700 dark:bg-lx-canvas dark:text-slate-300">
                          {v.slug}
                        </code>
                      </span>
                      {inheritancePath(chain(v), 'variant-chain-' + v.slug)}
                      {summaryPills(v)}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="min-w-0">
            {creating ? (
              <section data-testid="content-variant-form-section" className={CARD}>
                <h2 className="font-semibold text-lx-ink">{t('contentVariants.createTitle')}</h2>
                <form onSubmit={(e) => void submitCreate(e)} className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="variant-create-name" className={LABEL}>
                        {t('contentVariants.nameLabel')}
                      </label>
                      <input
                        id="variant-create-name"
                        type="text"
                        required
                        value={formName}
                        onChange={(e) => {
                          const next = e.target.value;
                          setFormName(next);
                          if (!slugTouched) setFormSlug(slugifyName(next));
                        }}
                        placeholder={t('contentVariants.namePlaceholder')}
                        className={INPUT}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="variant-create-slug" className={LABEL}>
                        {t('contentVariants.slugLabel')}
                      </label>
                      <input
                        id="variant-create-slug"
                        type="text"
                        required
                        value={formSlug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setFormSlug(e.target.value);
                        }}
                        placeholder={t('contentVariants.slugPlaceholder')}
                        className={INPUT + ' font-mono'}
                      />
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {t('contentVariants.slugHint')}
                      </p>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="variant-create-parent" className={LABEL}>
                      {t('contentVariants.parentLabel')}
                    </label>
                    <select
                      id="variant-create-parent"
                      value={formParentId}
                      onChange={(e) => setFormParentId(e.target.value)}
                      className={INPUT + ' sm:max-w-sm'}
                    >
                      <option value="">{t('contentVariants.parentNone')}</option>
                      {rootVariants.map((rv) => (
                        <option key={rv.id} value={rv.id}>
                          {rv.name} ({rv.slug})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="variant-create-instruction" className={LABEL}>
                      {t('contentVariants.instructionLabel')}
                    </label>
                    <textarea
                      id="variant-create-instruction"
                      rows={3}
                      value={formInstruction}
                      onChange={(e) => setFormInstruction(e.target.value)}
                      placeholder={t('contentVariants.instructionPlaceholder')}
                      className={INPUT}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                      {saving ? t('contentVariants.creating') : t('contentVariants.createSubmit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreating(false)}
                      className={BTN_SECONDARY}
                    >
                      {t('contentVariants.cancel')}
                    </button>
                  </div>
                </form>
              </section>
            ) : selected ? (
              <section data-testid="variant-detail" className="min-w-0 space-y-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-lx-ink">{selected.name}</h2>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700 dark:bg-lx-canvas dark:text-slate-300">
                    {selected.slug}
                  </code>
                  {inheritancePath(chain(selected), 'variant-detail-chain')}
                </div>
                <div
                  role="tablist"
                  aria-label={t('contentVariants.title')}
                  className="flex flex-wrap gap-1 border-b border-lx-line"
                >
                  {SUB_TABS.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      id={'variant-subtab-' + tab}
                      aria-selected={subTab === tab}
                      aria-controls={'variant-subpanel-' + tab}
                      data-testid={'variant-subtab-' + tab}
                      onClick={() => setSubTab(tab)}
                      className={
                        '-mb-px border-b-2 px-3 py-2 text-sm transition-colors ' +
                        (subTab === tab
                          ? 'border-lx-accent font-semibold text-lx-ink'
                          : 'border-transparent font-medium text-slate-600 hover:text-lx-ink dark:text-slate-300')
                      }
                    >
                      {tab === 'overrides'
                        ? t('contentVariants.subTabOverrides')
                        : tab === 'terminology'
                          ? t('contentVariants.subTabTerminology')
                          : t('contentVariants.subTabSettings')}
                    </button>
                  ))}
                </div>

                <div
                  role="tabpanel"
                  id={'variant-subpanel-' + subTab}
                  aria-labelledby={'variant-subtab-' + subTab}
                >
                  {subTab === 'overrides' ? (
                    <div className={CARD + ' min-w-0 overflow-hidden p-0 sm:p-0'}>
                      <ContentVariantGrid
                        key={selected.slug + ':' + gridRefresh}
                        projectId={projectId}
                        variant={{
                          slug: selected.slug,
                          name: selected.name,
                          parentSlug: selected.parentSlug,
                        }}
                        languages={languages.map((l) => l.code)}
                        compareInherited
                        onChanged={() => void load()}
                      />
                    </div>
                  ) : subTab === 'terminology' ? (
                    <TerminologyPanel
                      projectId={projectId}
                      variant={selected}
                      languages={languages}
                      canManage={canManage}
                      canTranslate={canTranslate}
                      onChanged={() => {
                        void load();
                        setGridRefresh((n) => n + 1);
                      }}
                      onNotice={setNotice}
                      onError={setErrMsg}
                    />
                  ) : (
                    <SettingsPanel
                      projectId={projectId}
                      variant={selected}
                      rootVariants={rootVariants}
                      canManage={canManage}
                      onChanged={() => void load()}
                      onArchived={() => {
                        setSelectedSlug(null);
                        void load();
                      }}
                      onNotice={setNotice}
                      onError={setErrMsg}
                    />
                  )}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function TerminologyPanel({
  projectId,
  variant,
  languages,
  canManage,
  canTranslate,
  onChanged,
  onNotice,
  onError,
}: {
  projectId: string;
  variant: VariantListItem;
  languages: ProjectLang[];
  canManage: boolean;
  canTranslate: boolean;
  onChanged: () => void;
  onNotice: (s: string) => void;
  onError: (s: string) => void;
}) {
  const t = useEditorT();
  const base = '/api/projects/' + projectId + '/variants/' + encodeURIComponent(variant.slug);
  const [instruction, setInstruction] = useState(variant.terminologyInstruction ?? '');
  const [savingInstruction, setSavingInstruction] = useState(false);
  const [terms, setTerms] = useState<GlossaryTermItem[]>([]);
  const [termSource, setTermSource] = useState('');
  const [termTarget, setTermTarget] = useState('');
  const [termLang, setTermLang] = useState('');
  const [termKind, setTermKind] = useState<'required' | 'preferred' | 'forbidden'>('required');
  const [termCaseSensitive, setTermCaseSensitive] = useState(false);
  const [termBusy, setTermBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [preview, setPreview] = useState<GeneratePreview | null>(null);
  const [startingJob, setStartingJob] = useState(false);

  useEffect(() => {
    setInstruction(variant.terminologyInstruction ?? '');
    setPreview(null);
  }, [variant.slug, variant.terminologyInstruction]);

  const loadTerms = useCallback(async () => {
    try {
      const res = await fetch(base + '/glossary', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setTerms(data.terms ?? []);
    } catch {
      /* ignore */
    }
  }, [base]);

  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

  async function saveInstruction(e: React.FormEvent) {
    e.preventDefault();
    if (savingInstruction) return;
    setSavingInstruction(true);
    onError('');
    try {
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminologyInstruction: instruction.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.saveFailed'));
      onNotice(t('contentVariants.savedMsg'));
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.saveFailed'));
    } finally {
      setSavingInstruction(false);
    }
  }

  async function addTerm(e: React.FormEvent) {
    e.preventDefault();
    if (termBusy || !termSource.trim()) return;
    setTermBusy(true);
    onError('');
    try {
      const res = await fetch(base + '/glossary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceTerm: termSource.trim(),
          targetTerm: termTarget.trim() || null,
          languageCode: termLang || null,
          kind: termKind,
          caseSensitive: termCaseSensitive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.glossaryAddFailed'));
      setTermSource('');
      setTermTarget('');
      setTermLang('');
      setTermKind('required');
      setTermCaseSensitive(false);
      await loadTerms();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.glossaryAddFailed'));
    } finally {
      setTermBusy(false);
    }
  }

  async function removeTerm(termId: string) {
    if (termBusy) return;
    setTermBusy(true);
    onError('');
    try {
      const res = await fetch(base + '/glossary?termId=' + encodeURIComponent(termId), {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.glossaryRemoveFailed'));
      await loadTerms();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.glossaryRemoveFailed'));
    } finally {
      setTermBusy(false);
    }
  }

  async function generatePreview() {
    setPreviewBusy(true);
    onError('');
    onNotice('');
    try {
      const res = await fetch(base + '/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.generateFailed'));
      setPreview({
        totalKeys: data.totalKeys ?? 0,
        totalPairs: data.totalPairs ?? 0,
        languages: data.languages ?? [],
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.generateFailed'));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function generateConfirm() {
    if (!preview || startingJob) return;
    setStartingJob(true);
    onError('');
    try {
      const res = await fetch(base + '/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.generateFailed'));
      onNotice(t('contentVariants.generateStarted', { count: data.itemCount ?? 0 }));
      setPreview(null);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.generateFailed'));
    } finally {
      setStartingJob(false);
    }
  }

  const kindLabel = (kind: GlossaryTermItem['kind']) =>
    kind === 'required'
      ? t('contentVariants.glossaryKindRequired')
      : kind === 'preferred'
        ? t('contentVariants.glossaryKindPreferred')
        : t('contentVariants.glossaryKindForbidden');

  return (
    <div className="min-w-0 space-y-4">
      <section className={CARD + ' min-w-0'} data-testid="variant-instruction-card">
        <form onSubmit={(e) => void saveInstruction(e)} className="space-y-3">
          <div className="min-w-0">
            <label htmlFor="variant-instruction" className={LABEL}>
              {t('contentVariants.instructionLabel')}
            </label>
            <textarea
              id="variant-instruction"
              rows={3}
              disabled={!canManage}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={t('contentVariants.instructionPlaceholder')}
              className={INPUT}
            />
          </div>
          {canManage && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingInstruction}
                className={BTN_PRIMARY}
                data-testid="variant-instruction-save"
              >
                {savingInstruction ? t('contentVariants.saving') : t('contentVariants.saveSubmit')}
              </button>
            </div>
          )}
        </form>
      </section>

      <section className={CARD + ' min-w-0'} data-testid="variant-glossary-card">
        <h3 className="text-sm font-semibold text-lx-ink">{t('contentVariants.glossaryTitle')}</h3>
        {terms.length === 0 ? (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            {t('contentVariants.glossaryEmpty')}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-lx-line rounded-lg border border-lx-line">
            {terms.map((term) => (
              <li
                key={term.id}
                data-testid={'variant-term-' + term.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-medium text-lx-ink">{term.sourceTerm}</span>
                  <span aria-hidden="true" className="text-slate-400">
                    →
                  </span>
                  <span className="text-slate-700 dark:text-slate-300">
                    {term.targetTerm ?? '—'}
                  </span>
                  <span className={PILL}>
                    {term.languageCode ?? t('contentVariants.glossaryLangAll')}
                  </span>
                  <span className={PILL}>{kindLabel(term.kind)}</span>
                  {term.caseSensitive && (
                    <span className={PILL}>{t('contentVariants.glossaryCaseSensitive')}</span>
                  )}
                </span>
                {canManage && (
                  <button
                    type="button"
                    disabled={termBusy}
                    onClick={() => void removeTerm(term.id)}
                    className="text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-400"
                  >
                    {t('contentVariants.glossaryRemove')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <form
            onSubmit={(e) => void addTerm(e)}
            data-testid="variant-glossary-add-form"
            className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12"
          >
            <div className="min-w-0 lg:col-span-3">
              <label htmlFor="variant-term-source" className={LABEL}>
                {t('contentVariants.glossarySourceLabel')}
              </label>
              <input
                id="variant-term-source"
                type="text"
                required
                value={termSource}
                onChange={(e) => setTermSource(e.target.value)}
                placeholder={t('contentVariants.glossarySourcePlaceholder')}
                className={INPUT}
              />
            </div>
            <div className="min-w-0 lg:col-span-3">
              <label htmlFor="variant-term-target" className={LABEL}>
                {t('contentVariants.glossaryTargetLabel')}
              </label>
              <input
                id="variant-term-target"
                type="text"
                value={termTarget}
                onChange={(e) => setTermTarget(e.target.value)}
                placeholder={t('contentVariants.glossaryTargetPlaceholder')}
                className={INPUT}
              />
            </div>
            <div className="min-w-0 lg:col-span-2">
              <label htmlFor="variant-term-lang" className={LABEL}>
                {t('contentVariants.glossaryLangLabel')}
              </label>
              <select
                id="variant-term-lang"
                value={termLang}
                onChange={(e) => setTermLang(e.target.value)}
                className={INPUT}
              >
                <option value="">{t('contentVariants.glossaryLangAll')}</option>
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.code}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 lg:col-span-2">
              <label htmlFor="variant-term-kind" className={LABEL}>
                {t('contentVariants.glossaryKindLabel')}
              </label>
              <select
                id="variant-term-kind"
                value={termKind}
                onChange={(e) =>
                  setTermKind(e.target.value as 'required' | 'preferred' | 'forbidden')
                }
                className={INPUT}
              >
                <option value="required">{t('contentVariants.glossaryKindRequired')}</option>
                <option value="preferred">{t('contentVariants.glossaryKindPreferred')}</option>
                <option value="forbidden">{t('contentVariants.glossaryKindForbidden')}</option>
              </select>
            </div>
            <div className="flex min-w-0 flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-2">
              <label className="flex items-center gap-1.5 py-2 text-xs text-slate-700 dark:text-slate-300">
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
                className={BTN_PRIMARY + ' whitespace-nowrap'}
              >
                {termBusy ? t('contentVariants.glossaryAdding') : t('contentVariants.glossaryAdd')}
              </button>
            </div>
          </form>
        )}
      </section>

      {canTranslate && (
        <section className={CARD + ' min-w-0'} data-testid="variant-generate-card">
          <h3 className="text-sm font-semibold text-lx-ink">
            {t('contentVariants.generateButton')}
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {t('contentVariants.generateHint')}
          </p>
          {!preview && (
            <button
              type="button"
              data-testid="variant-generate-btn"
              disabled={previewBusy}
              onClick={() => void generatePreview()}
              className={BTN_SECONDARY + ' mt-3'}
            >
              {previewBusy
                ? t('contentVariants.generatingPreview')
                : t('contentVariants.generateButton')}
            </button>
          )}
          {preview && (
            <div
              data-testid="variant-generate-preview"
              className="mt-3 rounded-lg border border-lx-line bg-slate-50 p-4 dark:bg-lx-canvas"
            >
              <h4 className="text-sm font-semibold text-lx-ink">
                {t('contentVariants.generatePreviewTitle', { name: variant.name })}
              </h4>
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
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {preview.totalPairs > 0 && (
                  <button
                    type="button"
                    data-testid="variant-generate-confirm-btn"
                    disabled={startingJob}
                    onClick={() => void generateConfirm()}
                    className={BTN_PRIMARY}
                  >
                    {startingJob
                      ? t('contentVariants.generateStarting')
                      : t('contentVariants.generateConfirm')}
                  </button>
                )}
                <button type="button" onClick={() => setPreview(null)} className={BTN_SECONDARY}>
                  {t('contentVariants.cancel')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function SettingsPanel({
  projectId,
  variant,
  rootVariants,
  canManage,
  onChanged,
  onArchived,
  onNotice,
  onError,
}: {
  projectId: string;
  variant: VariantListItem;
  rootVariants: VariantListItem[];
  canManage: boolean;
  onChanged: () => void;
  onArchived: () => void;
  onNotice: (s: string) => void;
  onError: (s: string) => void;
}) {
  const t = useEditorT();
  const base = '/api/projects/' + projectId + '/variants/' + encodeURIComponent(variant.slug);
  const [name, setName] = useState(variant.name);
  const [parentId, setParentId] = useState(variant.parentId ?? '');
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    setName(variant.name);
    setParentId(variant.parentId ?? '');
  }, [variant.slug, variant.name, variant.parentId]);

  const parentChoices = rootVariants.filter((rv) => rv.id !== variant.id);
  const hasChildren = variant.childrenCount > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    onError('');
    try {
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), parentId: parentId || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.saveFailed'));
      onNotice(t('contentVariants.savedMsg'));
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function archive() {
    if (!window.confirm(t('contentVariants.archiveConfirm', { name: variant.name }))) return;
    setArchiving(true);
    onError('');
    try {
      const res = await fetch(base + '?archive=true', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.archiveFailed'));
      onNotice(t('contentVariants.archivedMsg', { name: variant.name }));
      onArchived();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('contentVariants.archiveFailed'));
    } finally {
      setArchiving(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <section className={CARD + ' min-w-0'} data-testid="variant-settings-card">
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="variant-settings-name" className={LABEL}>
                {t('contentVariants.nameLabel')}
              </label>
              <input
                id="variant-settings-name"
                type="text"
                required
                disabled={!canManage}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={INPUT}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="variant-settings-slug" className={LABEL}>
                {t('contentVariants.slugLabel')}
              </label>
              <input
                id="variant-settings-slug"
                type="text"
                readOnly
                disabled
                value={variant.slug}
                className={INPUT + ' font-mono'}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t('contentVariants.slugReadOnlyHint')}
              </p>
            </div>
          </div>
          <div className="min-w-0">
            <label htmlFor="variant-settings-parent" className={LABEL}>
              {t('contentVariants.parentLabel')}
            </label>
            <select
              id="variant-settings-parent"
              disabled={!canManage || hasChildren}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className={INPUT + ' sm:max-w-sm'}
            >
              <option value="">{t('contentVariants.parentNone')}</option>
              {parentChoices.map((rv) => (
                <option key={rv.id} value={rv.id}>
                  {rv.name} ({rv.slug})
                </option>
              ))}
            </select>
            {hasChildren && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t('contentVariants.parentHasChildrenHint')}
              </p>
            )}
          </div>
          {canManage && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className={BTN_PRIMARY}
                data-testid="variant-settings-save"
              >
                {saving ? t('contentVariants.saving') : t('contentVariants.saveSubmit')}
              </button>
            </div>
          )}
        </form>
      </section>

      <section className={CARD + ' min-w-0 space-y-3'} data-testid="variant-cdn-card">
        <h3 className="text-sm font-semibold text-lx-ink">{t('contentVariants.cdnTitle')}</h3>
        <CopyField
          label={t('contentVariants.cdnPathLabel')}
          value={'/cdn/' + projectId + '/{version}/variants/' + variant.slug + '/{lng}/{ns}'}
          testId="variant-cdn-path"
        />
        <CopyField
          label={t('contentVariants.sdkSnippetLabel')}
          value={'variant: "' + variant.slug + '"'}
          testId="variant-sdk-snippet"
        />
      </section>

      {canManage && (
        <section
          className="min-w-0 rounded-xl border border-rose-300 bg-white p-4 sm:p-5 dark:border-rose-800 dark:bg-lx-surface"
          data-testid="variant-archive-card"
        >
          <h3 className="text-sm font-semibold text-rose-700 dark:text-rose-400">
            {t('contentVariants.dangerTitle')}
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {t('contentVariants.archiveHint')}
          </p>
          <button
            type="button"
            data-testid="variant-archive-btn"
            disabled={archiving}
            onClick={() => void archive()}
            className="mt-3 rounded-lg border border-rose-300 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950"
          >
            {archiving ? t('contentVariants.archiving') : t('contentVariants.archive')}
          </button>
        </section>
      )}
    </div>
  );
}
