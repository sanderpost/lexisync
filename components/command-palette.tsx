'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePaletteActions } from '@/components/palette-registry';
import { docsSiteUrl } from '@/lib/docs-redirects';

type Action = {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function CommandPalette() {
  const router = useRouter();
  const { t } = useTranslation('dashboard');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // Commands registered by the current page (e.g. Editor v2, ED-3).
  const extra = usePaletteActions();

  const baseActions: Action[] = useMemo(
    () => [
      {
        id: 'projects',
        label: t('nav.projects', { defaultValue: 'Projects' }),
        run: () => router.push('/'),
      },
      {
        id: 'settings',
        label: t('nav.apiKeys', { defaultValue: 'API keys' }),
        run: () => router.push('/settings'),
      },
      {
        id: 'docs',
        label: t('nav.docs', { defaultValue: 'Docs' }),
        run: () => {
          window.location.assign(docsSiteUrl());
        },
      },
    ],
    [router, t],
  );
  const actions = useMemo(() => [...baseActions, ...extra], [baseActions, extra]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q));
  }, [actions, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape' && open) {
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        data-testid="command-palette-trigger"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100 dark:border-lx-line dark:bg-lx-surface-subtle dark:text-slate-400 dark:hover:bg-lx-surface-hover"
      >
        <Search size={14} />
        <span className="truncate">
          {t('commandPalette.placeholder', { defaultValue: 'Search or jump to…' })}
        </span>
        <kbd className="ml-auto hidden items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-lx-line-strong dark:bg-lx-surface dark:text-slate-300 sm:inline-flex">
          <Command size={10} />K
        </kbd>
      </button>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 pt-[15vh] dark:bg-slate-950/70"
      data-testid="command-palette-overlay"
      onClick={close}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-lx-line dark:bg-lx-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-lx-line">
          <Search size={16} className="text-slate-600 dark:text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('commandPalette.placeholder', { defaultValue: 'Search or jump to…' })}
            className="flex-1 bg-transparent text-sm text-lx-ink placeholder:text-slate-400 outline-none dark:placeholder:text-slate-500"
            data-testid="command-palette-input"
          />
        </div>
        <ul className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">
              {t('commandPalette.empty', { defaultValue: 'No results' })}
            </li>
          ) : (
            filtered.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => {
                    // Close first so a command can move focus (e.g. to the editor search).
                    close();
                    a.run();
                  }}
                  className="flex w-full items-center px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                >
                  {a.label}
                  {a.hint ? (
                    <span className="ml-auto text-xs text-slate-600 dark:text-slate-400">
                      {a.hint}
                    </span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
