'use client';

import { useTranslation } from 'react-i18next';

export function PublishDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('dashboard');
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/70"
      data-testid="publish-dialog"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl border border-lx-line bg-white p-6 shadow-lg dark:bg-lx-surface">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-lx-ink">
          {t('publish.title', { defaultValue: 'Publish' })}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {t('publish.body', { defaultValue: 'Publish current translations to CDN.' })}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-lx-ink hover:bg-slate-50 dark:border-lx-line dark:hover:bg-lx-surface-hover"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
        </div>
      </div>
    </div>
  );
}
