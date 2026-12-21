'use client';

import { useTranslation } from 'react-i18next';

export function EditorToolbar({
  density,
  onDensityChange,
  search,
  onSearchChange,
  namespaces,
  namespace,
  onNamespaceChange,
}: {
  density: 'comfortable' | 'compact';
  onDensityChange: (d: 'comfortable' | 'compact') => void;
  search: string;
  onSearchChange: (v: string) => void;
  namespaces: string[];
  namespace: string;
  onNamespaceChange: (v: string) => void;
}) {
  const { t } = useTranslation('dashboard');
  return (
    <div
      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-lx-line dark:bg-lx-surface"
      data-testid="editor-toolbar"
    >
      <select
        value={namespace}
        onChange={(e) => onNamespaceChange(e.target.value)}
        className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm text-lx-ink dark:border-lx-line dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
        aria-label={t('editor.namespace', { defaultValue: 'Namespace' })}
      >
        {namespaces.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <input
        type="search"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={t('editor.search', { defaultValue: 'Search keys…' })}
        className="min-w-[12rem] flex-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm text-lx-ink dark:border-lx-line dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
        data-testid="editor-search"
      />
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => onDensityChange(density === 'compact' ? 'comfortable' : 'compact')}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm text-lx-ink dark:border-lx-line dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          data-testid="density-toggle"
          aria-pressed={density === 'compact'}
          aria-label={t('editor.density', { defaultValue: 'Density' })}
        >
          {density === 'compact'
            ? t('editor.compact', { defaultValue: 'Compact' })
            : t('editor.comfortable', { defaultValue: 'Comfortable' })}
        </button>
      </div>
    </div>
  );
}
