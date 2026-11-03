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
      <div
        className="flex h-full items-center justify-center p-4 text-sm text-slate-500"
        data-testid="editor-inspector"
      >
        <div data-testid="inspector-empty">
          {t('editor.selectKey', { defaultValue: 'Select a key to see details' })}
        </div>
      </div>
    );
  }
  return (
    <div className="p-4 text-sm" data-testid="editor-inspector">
      <p className="font-mono text-xs text-slate-500">{selected.namespace}</p>
      <p className="mt-1 font-semibold text-slate-900">{selected.identifier}</p>
      <p className="mt-2 text-xs text-slate-500">{selected.id}</p>
    </div>
  );
}