'use client';

import type { ReactNode, Ref } from 'react';
import { EDITOR_FILTER_STATUSES, EDITOR_FLAGS } from '@/lib/editor-v2/status-filter';
import { hasFilters, toggleFlag, type EditorFilters } from '@/lib/editor-v2/filter-url';
import { useEditorT } from './use-editor-t';
import type { StatusCounts } from './use-status-counts';

/**
 * Filter sidebar (ED-1 namespaces; ED-6 status and signal filters; ED-23
 * search at the top, focused with '/').
 */
export function EditorSidebar({
  search,
  onSearchChange,
  searchRef,
  namespaces,
  namespace,
  onNamespaceChange,
  filters,
  filterLang,
  languages = [],
  counts,
  onFiltersChange,
  children,
}: {
  /** ED-23: key/text search, above Namespaces. */
  search?: string;
  onSearchChange?: (v: string) => void;
  searchRef?: Ref<HTMLInputElement>;
  /** ED-6: status/flag filters for one language. */
  filters?: EditorFilters;
  filterLang?: string;
  languages?: string[];
  counts?: StatusCounts | null;
  onFiltersChange?: (f: EditorFilters) => void;
  namespaces: { name: string; keyCount: number }[];
  namespace: string;
  onNamespaceChange: (ns: string) => void;
  children?: ReactNode;
}) {
  const t = useEditorT();
  const total = namespaces.reduce((n, ns) => n + ns.keyCount, 0);
  const item = (active: boolean) =>
    `flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm ${
      active
        ? 'bg-lx-accent/10 font-medium text-lx-accent-ink dark:bg-sky-500/15'
        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-lx-surface-hover'
    }`;
  return (
    <div data-testid="editor-sidebar-content" className="space-y-4 p-2">
      {onSearchChange && (
        <div className="px-1 pt-1">
          <input
            ref={searchRef}
            type="search"
            value={search ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchLabel')}
            title={`${t('searchLabel')} (/)`}
            data-testid="editor-v2-search"
            className="h-7 w-full rounded border border-lx-line bg-white px-2 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500 dark:text-slate-400"
          />
        </div>
      )}
      <section aria-labelledby="ev2-ns-heading">
        <h2
          id="ev2-ns-heading"
          className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          {t('namespaces')}
        </h2>
        <ul className="space-y-0.5">
          <li>
            <button
              type="button"
              className={item(!namespace)}
              aria-pressed={!namespace}
              onClick={() => onNamespaceChange('')}
            >
              <span>{t('allNamespaces')}</span>
              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {total}
              </span>
            </button>
          </li>
          {namespaces.map((ns) => (
            <li key={ns.name}>
              <button
                type="button"
                className={item(namespace === ns.name)}
                aria-pressed={namespace === ns.name}
                onClick={() => onNamespaceChange(ns.name)}
                data-testid="sidebar-namespace"
              >
                <span className="truncate font-mono text-xs">{ns.name}</span>
                <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {ns.keyCount}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {filters && onFiltersChange && filterLang && (
        <section aria-labelledby="ev2-status-heading" data-testid="sidebar-status">
          <div className="flex items-center justify-between px-2 pb-1">
            <h2
              id="ev2-status-heading"
              className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              {t('filterStatus')}
            </h2>
            <select
              aria-label={t('filterStatusLang')}
              data-testid="filter-lang"
              value={filterLang}
              onChange={(e) => onFiltersChange({ ...filters, lang: e.target.value })}
              className="h-6 rounded border border-lx-line bg-white px-1 font-mono text-[11px] text-lx-ink dark:bg-lx-surface-subtle"
            >
              {languages.map((l) => {
                const waiting = counts?.progress[l]?.toReview;
                return (
                  <option key={l} value={l}>
                    {typeof waiting === 'number'
                      ? `${l} · ${t('toReviewCount', { count: waiting })}`
                      : l}
                  </option>
                );
              })}
            </select>
          </div>
          <ul className="space-y-0.5">
            <li>
              <button
                type="button"
                className={item(!filters.status)}
                aria-pressed={!filters.status}
                onClick={() => onFiltersChange({ ...filters, status: null })}
              >
                <span>{t('filterAllStatuses')}</span>
                <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {counts?.totalKeys ?? ''}
                </span>
              </button>
            </li>
            {EDITOR_FILTER_STATUSES.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  data-testid={`filter-status-${s}`}
                  className={item(filters.status === s)}
                  aria-pressed={filters.status === s}
                  onClick={() =>
                    onFiltersChange({
                      ...filters,
                      lang: filterLang,
                      status: filters.status === s ? null : s,
                    })
                  }
                >
                  <span>{t(`status.${s}`)}</span>
                  <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {counts
                      ? s === 'incomplete'
                        ? counts.statuses.needs_review +
                          counts.statuses.draft +
                          counts.statuses.untranslated
                        : counts.statuses[s]
                      : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <h3 className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {t('filterFlags')}
          </h3>
          <ul className="space-y-0.5">
            {EDITOR_FLAGS.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  data-testid={`filter-flag-${f}`}
                  className={item(filters.flags.includes(f))}
                  aria-pressed={filters.flags.includes(f)}
                  onClick={() =>
                    onFiltersChange({
                      ...filters,
                      lang: filterLang,
                      flags: toggleFlag(filters.flags, f),
                    })
                  }
                >
                  <span>{t(`flags.${f}`)}</span>
                  <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {counts?.flags[f] ?? ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasFilters(filters) && (
            <button
              type="button"
              data-testid="filter-clear"
              className="mt-2 px-2 text-xs text-lx-accent-ink hover:underline"
              onClick={() => onFiltersChange({ status: null, flags: [], lang: filters.lang })}
            >
              {t('filterClear')}
            </button>
          )}
        </section>
      )}
      {children}
    </div>
  );
}
