'use client';

import { useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { SectionIndicator } from '@/components/section-indicator';

export type EditorRow = {
  id: string;
  identifier: string;
  translations: Record<string, string>;
  meta?: Record<string, { stale?: boolean; reviewStatus?: string; origin?: string }>;
};

export type EditorGridProps = {
  rows: EditorRow[];
  visibleLangs: string[];
  refLang: string;
  density: 'comfortable' | 'compact';
  busy?: boolean;
  onSaveCell?: (identifier: string, lang: string, value: string) => void | Promise<void>;
  onOpenHistory?: (keyId: string, identifier: string, lang: string) => void;
};

export function EditorGrid({
  rows,
  visibleLangs,
  refLang,
  density,
  busy,
  onSaveCell,
  onOpenHistory,
}: EditorGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [focusedRow, setFocusedRow] = useState(0);
  const [focusedCol, setFocusedCol] = useState(0);

  const rowHeight = density === 'compact' ? 44 : 64;
  const cellPad = density === 'compact' ? 'px-2 py-1' : 'px-3 py-2';
  const font = density === 'compact' ? 'text-xs' : 'text-sm';

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  });

  const cols = ['key', ...visibleLangs];

  function move(r: number, c: number) {
    setFocusedRow(Math.max(0, Math.min(rows.length - 1, r)));
    setFocusedCol(Math.max(0, Math.min(cols.length - 1, c)));
  }

  return (
    <div
      ref={parentRef}
      className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-white"
      data-testid="translations-table"
      role="grid"
      aria-rowcount={rows.length + 1}
      aria-colcount={cols.length}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          move(focusedRow + 1, focusedCol);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          move(focusedRow - 1, focusedCol);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          move(focusedRow, focusedCol + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          move(focusedRow, focusedCol - 1);
        } else if (e.key === 'Home') {
          e.preventDefault();
          move(focusedRow, 0);
        } else if (e.key === 'End') {
          e.preventDefault();
          move(focusedRow, cols.length - 1);
        }
      }}
    >
      <div style={{ height: virtualizer.getTotalSize() + rowHeight, position: 'relative', width: '100%' }}>
        {/* header */}
        <div
          className="sticky top-0 z-20 flex border-b border-slate-200 bg-slate-50"
          data-testid="table-header"
          role="row"
          aria-rowindex={1}
          style={{ height: 36, position: 'sticky', top: 0 }}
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
          const k = rows[vi.index];
          const isFocusedRow = vi.index === focusedRow;
          return (
            <div
              key={k.id}
              data-testid="table-row"
              data-key-id={k.id}
              role="row"
              aria-rowindex={vi.index + 2}
              aria-selected={isFocusedRow}
              className="absolute left-0 top-0 flex w-full border-b border-slate-100"
              style={{
                transform: `translateY(${vi.start + 36}px)`,
                height: vi.size,
              }}
            >
              <div
                className={`sticky left-0 z-10 w-48 shrink-0 break-all bg-white px-4 py-2 align-top font-mono text-xs text-slate-600 ${cellPad}`}
                role="gridcell"
                tabIndex={focusedRow === vi.index && focusedCol === 0 ? 0 : -1}
              >
                <div className="flex items-start gap-2">
                  <SectionIndicator keyId={k.identifier} />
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
                return (
                  <div
                    key={code}
                    data-testid="editor-cell"
                    data-lang={code}
                    role="gridcell"
                    aria-label={`${k.identifier} — ${code}`}
                    tabIndex={isFocused ? 0 : -1}
                    className={`min-w-[14rem] ${cellPad} ${font}`}
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-1">
                      {meta?.stale ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                          stale
                        </span>
                      ) : null}
                    </div>
                    <textarea
                      aria-label={`${k.identifier} — ${code}`}
                      className={`w-full resize-y rounded-lg border px-3 py-2 ${font} min-h-[2.5rem] ${
                        meta?.stale ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                      }`}
                      defaultValue={k.translations[code] || ''}
                      disabled={busy}
                      rows={density === 'compact' ? 1 : 2}
                      placeholder={code === refLang ? '' : k.translations[refLang] || ''}
                      onBlur={(e) => {
                        const v = e.target.value;
                        if (v !== (k.translations[code] || '')) {
                          void onSaveCell?.(k.identifier, code, v);
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
