'use client';

import { useTranslation } from 'react-i18next';

export function EditorInspector({
  selected,
}: {
  selected?: { id: string; identifier: string; namespace?: string } | null;
}) {
  const { t } = useTranslation('dashboard');
  if (!selected) {
    return (
      <aside
        aria-labelledby="inspector-heading"
        aria-label="Translation details"
        data-testid="editor-inspector"
        className="flex h-full items-center justify-center p-4 text-sm text-slate-500 dark:text-slate-400"
      >
        <h2 id="inspector-heading" className="sr-only">
          Translation details
        </h2>
        <div data-testid="inspector-empty" role="status" aria-live="polite">
          {t('editor.selectKey', { defaultValue: 'Select a key to see details' })}
        </div>
      </aside>
    );
  }
  return (
    <aside
      aria-labelledby="inspector-heading"
      aria-label="Translation details"
      data-testid="editor-inspector"
      className="p-4 text-sm"
    >
      <h2 id="inspector-heading" className="sr-only">
        Translation details
      </h2>
      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{selected.namespace}</p>
      <p
        className="mt-1 font-semibold text-slate-900 dark:text-lx-ink"
        role="status"
        aria-live="polite"
      >
        {selected.identifier}
      </p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{selected.id}</p>
    </aside>
  );
}
