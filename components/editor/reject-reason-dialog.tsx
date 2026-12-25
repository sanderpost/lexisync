'use client';

import { useState } from 'react';
import { useEditorT } from './use-editor-t';

/** P2-05: reject needs a reason. Empty text cannot be submitted. */
export function RejectReasonDialog({
  lang,
  onCancel,
  onConfirm,
}: {
  lang: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const t = useEditorT();
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 dark:bg-slate-950/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-reason-title"
        data-testid="reject-reason"
        className="w-full max-w-md rounded-xl border border-lx-line bg-white p-4 shadow-lg dark:bg-lx-surface"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
      >
        <h2
          id="reject-reason-title"
          className="text-base font-semibold text-slate-800 dark:text-lx-ink"
        >
          {t('rejectTitle', { lang })}
        </h2>
        <label
          className="mt-3 block text-sm text-slate-700 dark:text-slate-200"
          htmlFor="reject-reason-input"
        >
          {t('rejectReasonLabel')}
          <textarea
            id="reject-reason-input"
            data-testid="reject-reason-input"
            autoFocus
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby="reject-reason-hint"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 dark:border-lx-line-strong dark:bg-lx-surface-subtle dark:text-lx-ink dark:placeholder:text-slate-500"
            rows={3}
          />
        </label>
        <p id="reject-reason-hint" className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          {t('rejectReasonHint')}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            data-testid="reject-reason-cancel"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 dark:border-lx-line-strong dark:text-slate-200 dark:hover:bg-lx-surface-hover"
          >
            {t('rejectCancel')}
          </button>
          <button
            type="button"
            data-testid="reject-reason-submit"
            disabled={!trimmed}
            onClick={() => onConfirm(trimmed)}
            className="rounded-lg bg-lx-accent px-3 py-1.5 text-sm font-medium text-lx-accent-ink disabled:opacity-40"
          >
            {t('rejectSubmit')}
          </button>
        </div>
      </div>
    </div>
  );
}
