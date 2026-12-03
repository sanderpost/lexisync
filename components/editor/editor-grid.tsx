'use client';

import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export type EditorRow = {
  id: string;
  identifier: string;
  /** Namespace the key belongs to (used by the single continuous table). */
  namespace?: string;
  translations: Record<string, string>;
  meta?: Record<string, { stale?: boolean; reviewStatus?: string; origin?: string }>;
};

export type EditorSection = {
  name: string;
  rows: EditorRow[];
};

type EditorItem =
  { type: 'section'; name: string; count: number } | { type: 'row'; row: EditorRow };

export type EditorGridProps = {
  /** Flat row list — kept for standalone/test usage. Ignored when `sections` is set. */
  rows?: EditorRow[];
  /** Single continuous table: one subsection per namespace + its key rows. */
  sections?: EditorSection[];
  visibleLangs: string[];
  refLang: string;
  density: 'comfortable' | 'compact';
  busy?: boolean;
  /** Whether another page can be requested when the sentinel scrolls into view. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onEndReached?: () => void;
  onSaveCell?: (
    identifier: string,
    lang: string,
    value: string,
    namespace?: string,
  ) => void | Promise<void>;
  onOpenHistory?: (keyId: string, identifier: string, lang: string) => void;
  /** Fill the parent's height instead of the 70vh card (Editor v2 shell). */
  fill?: boolean;
};

const HEADER_HEIGHT = 36;
const SECTION_HEIGHT = 36;

export function EditorGrid({
  rows,
  sections,
  visibleLangs,
  refLang,
  density,
  busy,
  hasMore,
  loadingMore,
  onEndReached,
  onSaveCell,
  onOpenHistory,
  fill = false,
}: EditorGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [focusedItem, setFocusedItem] = useState(0);
  const [focusedCol, setFocusedCol] = useState(0);

  const rowHeight = density === 'compact' ? 44 : 64;
  const cellPad = density === 'compact' ? 'px-2 py-1' : 'px-3 py-2';
  const font = density === 'compact' ? 'text-xs' : 'text-sm';

  // Mixed virtual list: namespace subsection header rows + key rows. Empty
  // sections are dropped so a search with no matches never leaves a dangling
  // header behind.
  const items = useMemo<EditorItem[]>(() => {
    if (sections) {
      const out: EditorItem[] = [];
      for (const section of sections) {
        if (section.rows.length === 0) continue;
        out.push({ type: 'section', name: section.name, count: section.rows.length });
        for (const row of section.rows) out.push({ type: 'row', row });
      }
      return out;
    }
    return (rows ?? []).map((row) => ({ type: 'row' as const, row }));
  }, [sections, rows]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => (items[index]?.type === 'section' ? SECTION_HEIGHT : rowHeight),
    overscan: 8,
  });

  const cols = ['key', ...visibleLangs];

  const onEndReachedRef = useRef(onEndReached);
  onEndReachedRef.current = onEndReached;

  // Infinite scroll: the sentinel lives at the very bottom of the scrollable
  // table content, so reaching the end of the loaded keys loads the next page.
  // The observer is rooted at the table's own scroll container (the grid scrolls
  // independently of the page). Guarded for jsdom, which has no IntersectionObserver.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onEndReachedRef.current?.();
      },
      { root: parentRef.current },
    );
    obs.observe(node);
    return () => obs.disconnect();
    // Re-observe after the list grows: if the sentinel is still in view (short
    // pages), a fresh observer fires immediately and keeps paging.
  }, [hasMore, items.length]);

  // Keep the roving-tabindex target valid when filtering/search shrinks the list.
  useEffect(() => {
    setFocusedItem((i) => Math.max(0, Math.min(i, items.length - 1)));
  }, [items.length]);

  function stepRow(dir: 1 | -1) {
    let i = focusedItem + dir;
    while (i >= 0 && i < items.length && items[i].type !== 'row') i += dir;
    if (i >= 0 && i < items.length) setFocusedItem(i);
  }

  function handleAnchorClick(e: MouseEvent<HTMLAnchorElement>, name: string) {
    e.preventDefault();
    const id = `ns-${name}`;
    const el = document.getElementById(id);
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.hash = id;
      window.history.replaceState(null, '', url.toString());
    }
  }

  const sentinelHeight = onEndReached ? 24 : 0;
  const contentHeight = HEADER_HEIGHT + virtualizer.getTotalSize() + sentinelHeight;
  const tableMinWidth = `${12 + visibleLangs.length * 14}rem`;

  return (
    <div
      ref={parentRef}
      className={
        fill
          ? 'min-h-0 flex-1 overflow-auto bg-white'
          : 'max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-white'
      }
      data-scroll-region={fill ? 'grid' : undefined}
      data-testid="editor-grid"
      role="grid"
      aria-rowcount={items.length + 1}
      aria-colcount={cols.length}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          stepRow(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          stepRow(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setFocusedCol((c) => Math.min(cols.length - 1, c + 1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setFocusedCol((c) => Math.max(0, c - 1));
        } else if (e.key === 'Home') {
          e.preventDefault();
          setFocusedItem(0);
          setFocusedCol(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          setFocusedItem(items.length - 1);
          setFocusedCol(cols.length - 1);
        }
      }}
    >
      <div
        data-testid="translations-table"
        style={{
          height: contentHeight,
          position: 'relative',
          width: '100%',
          minWidth: tableMinWidth,
        }}
      >
        {/* header */}
        <div
          className="sticky top-0 z-20 flex border-b border-slate-200 bg-slate-50"
          data-testid="table-header"
          role="row"
          aria-rowindex={1}
          style={{ height: HEADER_HEIGHT, position: 'sticky', top: 0, minWidth: tableMinWidth }}
        >
          <div
            className={`sticky left-0 z-30 w-48 shrink-0 bg-slate-50 px-4 py-2 font-medium ${font}`}
            role="columnheader"
          >
            Key
          </div>
          {visibleLangs.map((code) => (
            <div
              key={code}
              className={`min-w-[14rem] px-4 py-2 font-medium ${font}`}
              role="columnheader"
            >
              <span className="font-mono">{code}</span>
              {code === refLang ? (
                <span className="ml-1 text-[10px] uppercase tracking-wide text-slate-400">
                  source
                </span>
              ) : null}
            </div>
          ))}
        </div>
        {virtualizer.getVirtualItems().map((vi) => {
          const item = items[vi.index];
          if (!item) return null;
          const top = HEADER_HEIGHT + vi.start;

          if (item.type === 'section') {
            const label = `${item.name}, ${item.count} ${item.count === 1 ? 'key' : 'keys'}`;
            return (
              <div
                key={`ns-${item.name}`}
                id={`ns-${item.name}`}
                data-testid="namespace-section-header"
                data-namespace={item.name}
                role="row"
                aria-rowindex={vi.index + 2}
                aria-label={label}
                className="absolute left-0 top-0 flex w-full items-stretch border-b border-slate-200 border-l-[3px] border-l-sky-500 bg-slate-100"
                style={{
                  transform: `translateY(${top}px)`,
                  height: vi.size,
                  // Keep the section header clear of the sticky column header when
                  // an #ns-{name} anchor scrolls it into view.
                  scrollMarginTop: HEADER_HEIGHT,
                }}
              >
                <div
                  role="gridcell"
                  aria-colspan={cols.length}
                  className="flex w-full items-center gap-2 px-4 text-sm font-semibold text-slate-800"
                >
                  <a
                    href={`#ns-${item.name}`}
                    data-testid="namespace-anchor"
                    className="hover:text-sky-700 hover:underline"
                    title={`Copy link to ${item.name}`}
                    onClick={(e) => handleAnchorClick(e, item.name)}
                  >
                    {item.name}
                  </a>
                  <span className="font-normal text-slate-500">
                    · {item.count} {item.count === 1 ? 'key' : 'keys'}
                  </span>
                </div>
              </div>
            );
          }

          const k = item.row;
          const isFocusedRow = vi.index === focusedItem;
          return (
            <div
              key={k.id}
              data-testid="editor-row"
              data-key-id={k.id}
              role="row"
              aria-rowindex={vi.index + 2}
              aria-selected={isFocusedRow}
              className="absolute left-0 top-0 flex w-full border-b border-slate-100"
              style={{
                transform: `translateY(${top}px)`,
                height: vi.size,
              }}
            >
              <div
                className={`sticky left-0 z-10 w-48 shrink-0 break-all bg-white px-4 py-2 align-top font-mono text-xs text-slate-600 ${cellPad}`}
                role="gridcell"
                tabIndex={focusedItem === vi.index && focusedCol === 0 ? 0 : -1}
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    className="text-left hover:text-sky-700 hover:underline"
                    onClick={() =>
                      onOpenHistory?.(
                        k.id,
                        k.identifier,
                        visibleLangs.find((c) => c !== refLang) || refLang,
                      )
                    }
                  >
                    {k.identifier}
                  </button>
                </div>
              </div>
              {visibleLangs.map((code, ci) => {
                const meta = k.meta?.[code];
                const isFocused = isFocusedRow && focusedCol === ci + 1;
                const emptyTarget = code !== refLang && !k.translations[code]?.trim();
                return (
                  <div
                    key={code}
                    data-testid="editor-cell"
                    data-lang={code}
                    data-empty={emptyTarget || undefined}
                    role="gridcell"
                    aria-label={`${k.identifier} — ${code}${emptyTarget ? ' (missing translation)' : ''}`}
                    tabIndex={isFocused ? 0 : -1}
                    className={`relative min-w-[14rem] ${cellPad} ${font}`}
                  >
                    {(emptyTarget && density !== 'compact') || meta?.stale ? (
                      <div className="pointer-events-none absolute right-2 top-1.5 z-10 flex flex-wrap items-center gap-1">
                        {emptyTarget && density !== 'compact' ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                            missing
                          </span>
                        ) : null}
                        {meta?.stale ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                            stale
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <textarea
                      aria-label={`${k.identifier} — ${code}`}
                      className={`w-full resize-y rounded-lg border px-3 py-2 ${font} min-h-[2rem] focus:outline-none focus:ring-2 focus:ring-amber-300 ${(emptyTarget && density !== 'compact') || meta?.stale ? 'pr-14' : ''} ${
                        emptyTarget
                          ? 'border-amber-300 border-l-4 bg-amber-50/40'
                          : meta?.stale
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200'
                      }`}
                      defaultValue={k.translations[code] || ''}
                      disabled={busy}
                      rows={density === 'compact' ? 1 : 2}
                      placeholder={code === refLang ? '' : k.translations[refLang] || ''}
                      onBlur={(e) => {
                        const v = e.target.value;
                        if (v !== (k.translations[code] || '')) {
                          void onSaveCell?.(k.identifier, code, v, k.namespace);
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
        {onEndReached ? (
          <div
            ref={sentinelRef}
            data-testid="infinite-scroll-sentinel"
            aria-live="polite"
            className="absolute left-0 w-full text-xs text-slate-500"
            style={{ top: HEADER_HEIGHT + virtualizer.getTotalSize(), height: sentinelHeight }}
          >
            {loadingMore ? <span data-testid="loading-more">Loading more…</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
