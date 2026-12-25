'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** P2-13: download the whole project as a backup zip (project managers only). */
export function ProjectBackupPanel({ projectId }: { projectId: string }) {
  const { t } = useTranslation('auth');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/projects/${projectId}/backup`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || t('projectBackup.failed'));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const disposition = res.headers.get('content-disposition') || '';
      const named = /filename="([^"]+)"/.exec(disposition);
      link.download = named?.[1] || 'lexisync-backup.zip';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('projectBackup.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-6 rounded-xl border border-lx-line bg-white p-4 shadow-sm dark:bg-lx-surface sm:p-6"
      aria-labelledby="project-backup-title"
    >
      <h2 id="project-backup-title" className="text-lg font-semibold text-lx-ink">
        {t('projectBackup.title')}
      </h2>
      <p className="mt-1 text-sm text-lx-ink-muted">{t('projectBackup.intro')}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
        data-testid="project-backup-download"
      >
        {busy ? t('projectBackup.downloading') : t('projectBackup.download')}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-400">
          {error}
        </p>
      )}
    </section>
  );
}
