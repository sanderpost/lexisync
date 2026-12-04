'use client';

import { useState } from 'react';
import type { BulkAction } from '@/lib/editor-v2/selection';
import { NL } from './copy-nl';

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
  const [tag, setTag] = useState('');
  const btn =
    'rounded border border-lx-line bg-white px-2 py-0.5 hover:border-lx-accent disabled:opacity-50';
  return (
    <div
      role="toolbar"
      aria-label={NL.selectionLong(pairs, keys)}
      data-testid="bulk-bar"
      className="flex flex-wrap items-center gap-2 border-b border-lx-line bg-sky-50 px-3 py-1.5 text-[12px]"
    >
      <span data-testid="bulk-count" className="font-medium text-slate-700">
        {NL.selectionLong(pairs, keys)}
      </span>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('approve')}>
        {NL.bulkApprove}
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('reopen')}>
        {NL.bulkReopen}
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => onAction('copySource')}>
        {NL.bulkCopySource}
      </button>
      <button
        type="button"
        className={btn}
        disabled={busy}
        onClick={() => {
          if (window.confirm(NL.bulkClearConfirm(pairs))) onAction('clear');
        }}
      >
        {NL.bulkClear}
      </button>
      {aiEnabled && (
        <button type="button" className={btn} disabled={busy} onClick={() => onAction('ai')}>
          {NL.bulkAi}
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
          aria-label={NL.bulkTag}
          data-testid="bulk-tag-input"
          value={tag}
          placeholder={NL.bulkTagPlaceholder}
          onChange={(e) => setTag(e.target.value)}
          className="w-24 rounded border border-lx-line px-1 py-0.5"
        />
        <button type="submit" className={btn} disabled={busy || !tag.trim()}>
          {NL.bulkTag}
        </button>
      </form>
      <button type="button" className={`${btn} ml-auto`} onClick={onClear}>
        {NL.bulkDeselect}
      </button>
      {busy && <span role="status">{NL.bulkBusy}</span>}
    </div>
  );
}
