'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEditorT } from './use-editor-t';

type ResolvedEntry = {
  keyId: string;
  key: string;
  namespace: string;
  languageCode: string;
  value: string;
  source: 'variant' | 'parent' | 'base';
  stale: boolean;
  /** UI-10: inherited (parent/Base) value behind an own override (compareInherited). */
  inheritedValue?: string | null;
  inheritedSource?: 'parent' | 'base' | null;
  override?: {
    id: string;
    variantId: string;
    variantSlug: string;
    contentStatus: string;
    reviewStatus: string;
    origin: string;
    stale: boolean;
  };
};

type MissingIssue = {
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  matchedTerms: string[];
};

type FilterTab = 'all' | 'overrides' | 'drafts' | 'stale' | 'missing';

export function ContentVariantGrid({
  projectId,
  variant,
  languages,
  namespaceFilter,
  onBackToBase,
  compareInherited = false,
  onChanged,
}: {
  projectId: string;
  variant: { slug: string; name: string; parentSlug: string | null };
  languages: string[];
  namespaceFilter?: string | null;
  /** Optional: the Variants tab has no Base grid to go back to. */
  onBackToBase?: () => void;
  /** UI-10: show Inherited (Base / Parent) next to the variant override. */
  compareInherited?: boolean;
  /** Called after an override is saved, activated or reset. */
  onChanged?: () => void;
}) {
  const t = useEditorT();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<ResolvedEntry[]>([]);
  const [missing, setMissing] = useState<MissingIssue[]>([]);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [langFilter, setLangFilter] = useState('');
  const [search, setSearch] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const resolvedParams = new URLSearchParams({ includeDrafts: 'true' });
      if (compareInherited) resolvedParams.set('includeInherited', 'true');
      if (namespaceFilter) resolvedParams.set('namespace', namespaceFilter);
      if (langFilter) resolvedParams.set('lng', langFilter);
      const qualityParams = new URLSearchParams();
      if (langFilter) qualityParams.set('languageCode', langFilter);

      const [resResolved, resQuality] = await Promise.all([
        fetch(
          `/api/projects/${projectId}/variants/${encodeURIComponent(variant.slug)}/resolved?${resolvedParams.toString()}`,
          { cache: 'no-store' },
        ),
        fetch(
          `/api/projects/${projectId}/variants/${encodeURIComponent(variant.slug)}/quality?${qualityParams.toString()}`,
          { cache: 'no-store' },
        ),
      ]);
      const dataResolved = await resResolved.json().catch(() => ({}));
      if (!resResolved.ok)
        throw new Error(dataResolved.error || t('contentVariants.editorLoadFailed'));
      const dataQuality = await resQuality.json().catch(() => ({}));
      setEntries(dataResolved.entries ?? []);
      setMissing(resQuality.ok ? (dataQuality.missingOverrides ?? []) : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('contentVariants.editorLoadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, variant.slug, namespaceFilter, langFilter, compareInherited, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const missingSet = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of missing) {
      if (namespaceFilter && m.namespace !== namespaceFilter) continue;
      map.set(`${m.keyId}:${m.languageCode}`, m.matchedTerms);
    }
    return map;
  }, [missing, namespaceFilter]);

  const counts = useMemo(() => {
    let overrides = 0;
    let drafts = 0;
    let stale = 0;
    for (const e of entries) {
      if (e.source === 'variant') overrides++;
      if (e.source === 'variant' && e.override?.contentStatus === 'draft') drafts++;
      if (e.source === 'variant' && e.stale) stale++;
    }
    return {
      all: entries.length,
      overrides,
      drafts,
      stale,
      missing: missingSet.size,
    };
  }, [entries, missingSet]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      const rowId = `${e.keyId}:${e.languageCode}`;
      if (filter === 'overrides' && e.source !== 'variant') return false;
      if (
        filter === 'drafts' &&
        !(e.source === 'variant' && e.override?.contentStatus === 'draft')
      ) {
        return false;
      }
      if (filter === 'stale' && !(e.source === 'variant' && e.stale)) return false;
      if (filter === 'missing' && !missingSet.has(rowId)) return false;
      if (!q) return true;
      return (
        e.key.toLowerCase().includes(q) ||
        e.namespace.toLowerCase().includes(q) ||
        e.value.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, missingSet, search]);

  async function saveOverride(
    row: ResolvedEntry,
    value: string,
    contentStatus: 'active' | 'draft' = 'active',
  ) {
    const rowId = `${row.keyId}:${row.languageCode}`;
    setBusyKey(rowId);
    setFeedback('');
    try {
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(variant.slug)}/overrides`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            keyId: row.keyId,
            languageCode: row.languageCode,
            value,
            contentStatus,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.overrideFailed'));
      setDraftValues((prev) => {
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
      onChanged?.();
      setFeedback(
        row.override?.contentStatus === 'draft' && contentStatus === 'active'
          ? t('contentVariants.overrideActivated')
          : t('contentVariants.overrideSaved'),
      );
      await load();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : t('contentVariants.overrideFailed'));
    } finally {
      setBusyKey(null);
    }
  }

  async function resetToInherited(row: ResolvedEntry) {
    const rowId = `${row.keyId}:${row.languageCode}`;
    setBusyKey(rowId);
    setFeedback('');
    try {
      const params = new URLSearchParams({
        keyId: row.keyId,
        languageCode: row.languageCode,
      });
      const res = await fetch(
        `/api/projects/${projectId}/variants/${encodeURIComponent(variant.slug)}/overrides?${params.toString()}`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('contentVariants.overrideFailed'));
      setDraftValues((prev) => {
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
      onChanged?.();
      setFeedback(t('contentVariants.overrideReset'));
      await load();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : t('contentVariants.overrideFailed'));
    } finally {
      setBusyKey(null);
    }
  }

  const filterTabs: { key: FilterTab; label: string }[] = [
    { key: 'all', label: t('contentVariants.filterAll', { count: counts.all }) },
    { key: 'overrides', label: t('contentVariants.filterOverrides', { count: counts.overrides }) },
    { key: 'drafts', label: t('contentVariants.filterDrafts', { count: counts.drafts }) },
    { key: 'stale', label: t('contentVariants.filterStale', { count: counts.stale }) },
    { key: 'missing', label: t('contentVariants.filterMissing', { count: counts.missing }) },
  ];

  return (
    <div data-testid="content-variant-grid" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lx-line bg-slate-50 px-3 py-2 text-xs dark:bg-lx-canvas">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-lx-ink">{variant.name}</span>
          <code className="rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-700 border border-lx-line dark:bg-lx-surface dark:text-slate-300">
            {variant.slug}
          </code>
          {variant.parentSlug && (
            <span className="rounded-full border border-lx-line px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              {t('contentVariants.parentBadge', { slug: variant.parentSlug })}
            </span>
          )}
          <span className="text-slate-500 dark:text-slate-400">
            {t('contentVariants.editorShowing', { shown: rows.length, total: entries.length })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {feedback && (
            <span role="status" className="text-emerald-700 dark:text-emerald-400">
              {feedback}
            </span>
          )}
          <Link
            href={
              '/projects/' + projectId + '/variants?variant=' + encodeURIComponent(variant.slug)
            }
            className="rounded border border-lx-line bg-white px-2 py-1 text-slate-700 hover:bg-slate-100 dark:bg-lx-surface dark:text-slate-200 dark:hover:bg-lx-surface-hover"
          >
            {t('contentVariants.editorManageLink')}
          </Link>
          {onBackToBase && (
            <button
              type="button"
              onClick={onBackToBase}
              className="rounded border border-lx-line bg-white px-2 py-1 text-slate-700 hover:bg-slate-100 dark:bg-lx-surface dark:text-slate-200 dark:hover:bg-lx-surface-hover"
            >
              {t('contentVariants.editorBackToBase')}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-lx-line bg-white px-3 py-2 text-xs dark:bg-lx-surface">
        <div className="flex flex-wrap items-center gap-1" role="tablist">
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              data-testid={`variant-filter-${tab.key}`}
              onClick={() => setFilter(tab.key)}
              className={
                filter === tab.key
                  ? 'rounded-md bg-lx-accent px-2.5 py-1 font-medium text-lx-accent-ink'
                  : 'rounded-md border border-lx-line px-2.5 py-1 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover'
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label={t('contentVariants.editorAllLanguages')}
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            className="h-7 rounded border border-lx-line bg-white px-2 text-xs text-lx-ink dark:bg-lx-canvas"
          >
            <option value="">{t('contentVariants.editorAllLanguages')}</option>
            {languages.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('contentVariants.editorSearchPlaceholder')}
            className="h-7 w-48 rounded border border-lx-line bg-white px-2 text-xs text-lx-ink dark:bg-lx-canvas"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
            {t('contentVariants.editorLoading')}
          </p>
        ) : error ? (
          <p role="alert" className="p-4 text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
            {t('contentVariants.editorEmpty')}
          </p>
        ) : (
          <ul className="divide-y divide-lx-line">
            {rows.map((row) => {
              const rowId = `${row.keyId}:${row.languageCode}`;
              const inherited = row.source !== 'variant';
              const isDraft = row.source === 'variant' && row.override?.contentStatus === 'draft';
              const matchedTerms = missingSet.get(rowId);
              const currentValue = rowId in draftValues ? draftValues[rowId] : row.value;
              const dirty = currentValue !== row.value;
              const busy = busyKey === rowId;

              return (
                <li
                  key={rowId}
                  data-testid={`variant-row-${row.namespace}-${row.key}-${row.languageCode}`}
                  className={
                    inherited
                      ? 'flex flex-col gap-2 bg-slate-50 px-4 py-3 dark:bg-lx-canvas'
                      : 'flex flex-col gap-2 bg-white px-4 py-3 dark:bg-lx-surface'
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {row.namespace}
                      </span>
                      <span className="font-mono font-medium text-lx-ink">{row.key}</span>
                      <span className="rounded border border-lx-line px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {row.languageCode}
                      </span>
                      {row.source === 'base' && (
                        <span className="rounded-full border border-lx-line px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {t('contentVariants.badgeInheritedBase')}
                        </span>
                      )}
                      {row.source === 'parent' && (
                        <span className="rounded-full border border-lx-line px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {t('contentVariants.badgeInheritedParent')}
                        </span>
                      )}
                      {row.source === 'variant' && (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:bg-sky-950 dark:text-sky-200">
                          {t('contentVariants.badgeOverride')}
                        </span>
                      )}
                      {isDraft && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                          {t('contentVariants.badgeDraft')}
                        </span>
                      )}
                      {row.source === 'variant' && row.stale && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-950 dark:text-rose-200">
                          {t('contentVariants.badgeStale')}
                        </span>
                      )}
                      {matchedTerms && matchedTerms.length > 0 && (
                        <span
                          title={t('contentVariants.missingTermsHint', {
                            terms: matchedTerms.join(', '),
                          })}
                          className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                        >
                          {t('contentVariants.badgeMissing')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {isDraft && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveOverride(row, currentValue, 'active')}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:opacity-95 disabled:opacity-50"
                        >
                          {busy
                            ? t('contentVariants.actionActivating')
                            : t('contentVariants.actionActivateDraft')}
                        </button>
                      )}
                      {row.source === 'variant' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void resetToInherited(row)}
                          className="rounded border border-lx-line px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                        >
                          {busy
                            ? t('contentVariants.actionResetting')
                            : t('contentVariants.actionResetInherited')}
                        </button>
                      )}
                      {dirty && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveOverride(row, currentValue, 'active')}
                          className="rounded bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink disabled:opacity-50"
                        >
                          {busy
                            ? t('contentVariants.actionSaving')
                            : t('contentVariants.actionSaveOverride')}
                        </button>
                      )}
                    </div>
                  </div>
                  {compareInherited && (
                    <div className="grid min-w-0 gap-3 md:grid-cols-2">
                      <div className="min-w-0">
                        <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          {(inherited ? row.source === 'parent' : row.inheritedSource === 'parent')
                            ? t('contentVariants.inheritedParentLabel')
                            : t('contentVariants.inheritedBaseLabel')}
                        </span>
                        <p
                          data-testid={
                            'variant-inherited-' +
                            row.namespace +
                            '-' +
                            row.key +
                            '-' +
                            row.languageCode
                          }
                          className="min-h-[3.25rem] whitespace-pre-wrap break-words rounded-lg border border-lx-line bg-slate-50 px-3 py-1.5 text-sm text-slate-600 dark:bg-lx-canvas dark:text-slate-300"
                        >
                          {inherited ? row.value : (row.inheritedValue ?? '—')}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          {t('contentVariants.overrideLabel')}
                        </span>
                        <textarea
                          rows={2}
                          aria-label={t('contentVariants.overrideLabel')}
                          value={inherited && !(rowId in draftValues) ? '' : currentValue}
                          placeholder={
                            inherited
                              ? t('contentVariants.overridePlaceholder', {
                                  value: row.value,
                                })
                              : undefined
                          }
                          onChange={(e) =>
                            setDraftValues((prev) => ({ ...prev, [rowId]: e.target.value }))
                          }
                          className="w-full min-w-0 rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink dark:bg-lx-canvas"
                        />
                      </div>
                    </div>
                  )}
                  {!compareInherited && (
                    <textarea
                      rows={2}
                      value={currentValue}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [rowId]: e.target.value }))
                      }
                      className={
                        inherited
                          ? 'w-full rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-slate-600 dark:bg-lx-surface dark:text-slate-300'
                          : 'w-full rounded-lg border border-lx-line bg-white px-3 py-1.5 text-sm text-lx-ink dark:bg-lx-canvas'
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
