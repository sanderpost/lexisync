'use client';

import { useState } from 'react';
import type { BulkAction } from '@/lib/editor-v2/selection';
import { useEditorT } from './use-editor-t';
import { selectionLongText } from '@/lib/editor-v2/i18n/format';

/** ED-11: actions on the selected language rows. */
export function BulkBar({
  pairs,
  keys,
  busy,
  aiEnabled,
  onAction,
  onClear,
}: {
  pairs: number;
  keys: number;
  busy: boolean;
  aiEnabled: boolean;
  onAction: (action: BulkAction, tag?: string) => void;
  onClear: () => void;
}) {
  const t = useEditorT();
  const [tag, setTag] = useState('');
  const btn =
    'rounded border border-lx-line bg-white px-2 py-0.5 text-lx-ink hover:border-lx-accent hover:bg-slate-50 disabled:opacity-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover';
  return (
    <div
      role="toolbar"
      aria-label={selectionLongText(t, pairs, keys)}
      data-testid="bulk-bar"
      className="flex flex-wrap items-center gap-2 border-b border-lx-line bg-sky-50 px-3 py-1.5 text-[12px] dark:bg-sky-950/40"
    >
      <span data-testid="bulk-count" className="font-medium text-slate-700 dark:text-slate-200">
        {selectionLongText(t, pairs, keys)}
      </span>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('approve')}>
        {t('bulkApprove')}
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('reopen')}>
        {t('bulkReopen')}
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('copySource')}>
        {t('bulkCopySource')}
      </button>
      <button
        type="button"
        className={btn}
        disabled={busy}
        onClick={() => {
          if (window.confirm(t('bulkClearConfirm', { count: pairs }))) onAction('clear');
        }}
      >
        {t('bulkClear')}
      </button>
      {aiEnabled && (
        <button type="button" className={btn} disabled={busy} onClick={() => onAction('ai')}>
          {t('bulkAi')}
        </button>
      )}
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tag.trim()) return;
          onAction('tag', tag.trim());
          setTag('');
        }}
      >
        <input
          aria-label={t('bulkTag')}
          data-testid="bulk-tag-input"
          value={tag}
          placeholder={t('bulkTagPlaceholder')}
          onChange={(e) => setTag(e.target.value)}
          className="w-24 rounded border border-lx-line bg-white px-1 py-0.5 text-lx-ink placeholder:text-slate-600 dark:bg-lx-surface-subtle dark:placeholder:text-slate-400"
        />
        <button type="submit" className={btn} disabled={busy || !tag.trim()}>
          {t('bulkTag')}
        </button>
      </form>
      <button type="button" className={`${btn} ml-auto`} onClick={onClear}>
        {t('bulkDeselect')}
      </button>
      {busy && <span role="status">{t('bulkBusy')}</span>}
    </div>
  );
}
