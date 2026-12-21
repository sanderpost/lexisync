'use client';

import type { ReactNode } from 'react';
import { useEditorT } from './use-editor-t';

export type SaveState = 'idle' | 'saving' | 'failed';

/** Bottom status bar (ED-1): save state, selection count, shortcut hint. */
export function EditorStatusBar({
  saveState,
  selectionCount,
  message,
  extra,
  job,
}: {
  saveState: SaveState;
  selectionCount: number;
  message?: string;
  extra?: string;
  /** ED-11: running AI job progress with cancel. */
  job?: ReactNode;
}) {
  const t = useEditorT();
  const save =
    saveState === 'saving' ? t('saving') : saveState === 'failed' ? t('saveFailed') : t('saveIdle');
  return (
    <div
      data-testid="editor-statusbar"
      className="flex h-6 shrink-0 items-center gap-4 border-t border-lx-line bg-white px-3 text-[11px] text-slate-500 dark:bg-lx-surface dark:text-slate-400"
    >
      <span
        data-testid="save-state"
        data-state={saveState}
        className={
          saveState === 'failed' ? 'font-medium text-rose-600 dark:text-rose-400' : undefined
        }
      >
        {save}
      </span>
      <span data-testid="selection-count">{t('selection', { n: selectionCount })}</span>
      {extra ? <span>{extra}</span> : null}
      {job}
      {message ? (
        <span className="truncate text-slate-700 dark:text-slate-200" data-testid="status-message">
          {message}
        </span>
      ) : null}
      <span className="ml-auto hidden truncate sm:inline" data-testid="shortcut-hint">
        {t('shortcutHint')}
      </span>
    </div>
  );
}
