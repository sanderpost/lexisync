'use client';

import { useState, useRef, useMemo } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { LANGUAGES_SORTED, type Language } from '@/lib/languages';

function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function LanguageMultiSelect({
  value,
  onChange,
  languages = LANGUAGES_SORTED as Language[],
  exclude = [],
  placeholder = 'Search languages…',
  max,
  disabled = false,
  id,
  ariaLabel = 'Languages',
}: {
  value: string[];
  onChange: (codes: string[]) => void;
  languages?: Language[];
  exclude?: string[];
  placeholder?: string;
  max?: number;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const parentRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return languages
      .filter((l) => !exclude.includes(l.code))
      .filter((l) => {
        if (!q) return true;
        return (
          normalize(l.code).includes(q) ||
          normalize(l.name).includes(q) ||
          normalize(l.nativeName || '').includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [query, languages, exclude]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 32,
    overscan: 8,
  });

  function add(code: string) {
    if (value.includes(code)) return;
    if (exclude.includes(code)) return;
    if (max && value.length >= max) return;
    onChange([...value, code]);
    setQuery('');
  }

  function remove(code: string) {
    onChange(value.filter((c) => c !== code));
  }

  return (
    <div data-testid="language-multiselect" className="relative">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 focus-within:ring-2 focus-within:ring-sky-100">
        {value.map((code) => {
          const lang = languages.find((l) => l.code === code);
          return (
            <span
              key={code}
              data-testid="language-chip"
              className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-xs text-sky-700"
            >
              {code} — {lang?.name}
              <button
                data-testid="language-chip-remove"
                type="button"
                aria-label={`Remove ${lang?.name}`}
                onClick={() => remove(code)}
                className="text-sky-500 hover:text-sky-800"
              >
                ×
              </button>
            </span>
          );
        })}
        <input
          id={id}
          data-testid="language-multiselect-input"
          role="combobox"
          aria-expanded={open}
          aria-controls="language-dropdown"
          aria-autocomplete="list"
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !query && value.length) {
              remove(value[value.length - 1]);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlight((h) => Math.min(h + 1, filtered.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const item = filtered[highlight];
              if (item) add(item.code);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          className="min-w-[8rem] flex-1 border-0 bg-transparent px-1 py-0.5 text-sm outline-none"
          aria-label={ariaLabel}
        />
      </div>
      <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
        <span>{value.length} selected</span>
        {value.length > 0 && (
          <button
            data-testid="language-clear-all"
            type="button"
            onClick={() => onChange([])}
            className="text-sky-600 hover:underline"
          >
            Clear all
          </button>
        )}
      </div>
      {open && (
        <div
          id="language-dropdown"
          data-testid="language-dropdown"
          role="listbox"
          ref={parentRef}
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-slate-500">
              No languages found for '{query}'.
            </div>
          ) : (
            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const lang = filtered[virtualRow.index];
                const isSelected = value.includes(lang.code);
                const isExcluded = exclude.includes(lang.code);
                return (
                  <button
                    key={lang.code}
                    data-testid={isExcluded ? 'language-option-disabled' : 'language-option'}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={isExcluded}
                    disabled={isExcluded || isSelected}
                    title={isExcluded ? 'Base language' : undefined}
                    onClick={() => add(lang.code)}
                    className="absolute left-0 top-0 flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    style={{ transform: `translateY(${virtualRow.start}px)`, height: 32 }}
                  >
                    <span className="font-mono text-xs text-slate-500">{lang.code}</span>
                    <span>{lang.name}</span>
                    {lang.nativeName && lang.nativeName !== lang.name && (
                      <span className="text-slate-400">({lang.nativeName})</span>
                    )}
                    {isSelected && <span className="ml-auto text-sky-600">✓</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      <div aria-live="polite" className="sr-only" />
    </div>
  );
}
