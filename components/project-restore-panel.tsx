'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Restored = {
  projectId: string;
  name: string;
  counts: { keys: number; translations: number; screenshots: number };
  warnings: string[];
};

/** P2-13: restore a project backup zip as a new project in this organization. */
export function ProjectRestorePanel() {
  const { t } = useTranslation('auth');
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Restored | null>(null);

  async function restore() {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setDone(null);
    try {
      const query = name.trim() ? `?name=${encodeURIComponent(name.trim())}` : '';
      const res = await fetch(`/api/projects/restore${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: file,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<Restored> & { error?: string };
      if (!res.ok || !data.projectId) {
        setError(
          res.status === 403
            ? t('projectRestore.forbidden')
            : data.error || t('projectRestore.failed'),
        );
        return;
      }
      setDone(data as Restored);
    } catch {
      setError(t('projectRestore.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-6 rounded-xl border border-lx-line bg-white p-4 shadow-sm dark:bg-lx-surface sm:p-6"
      aria-labelledby="project-restore-title"
    >
      <h2 id="project-restore-title" className="text-lg font-semibold text-lx-ink">
        {t('projectRestore.title')}
      </h2>
      <p className="mt-1 text-sm text-lx-ink-muted">{t('projectRestore.intro')}</p>
      <label className="mt-4 block text-sm text-lx-ink">
        <span className="mb-1 block font-medium">{t('projectRestore.file')}</span>
        <input
          type="file"
          accept=".zip,application/zip"
          data-testid="project-restore-file"
          className="block w-full text-sm text-lx-ink-muted file:mr-3 file:rounded-lg file:border file:border-lx-line-strong file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-lx-ink hover:file:bg-slate-50 dark:file:bg-lx-surface-subtle dark:hover:file:bg-lx-surface-hover"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <label className="mt-4 block text-sm text-lx-ink">
        <span className="mb-1 block font-medium">{t('projectRestore.name')}</span>
        <input
          type="text"
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
          data-testid="project-restore-name"
          className="w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
        />
        <span className="mt-1 block text-xs text-lx-ink-muted">{t('projectRestore.nameHint')}</span>
      </label>
      <button
        type="button"
        disabled={!file || busy}
        onClick={() => void restore()}
        className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
      >
        {busy ? t('projectRestore.restoring') : t('projectRestore.restore')}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-400">
          {error}
        </p>
      )}
      {done && (
        <div role="status" className="mt-3 text-sm text-lx-ink">
          <p>
            {t('projectRestore.done', {
              name: done.name,
              keys: done.counts.keys,
              translations: done.counts.translations,
              screenshots: done.counts.screenshots,
            })}
          </p>
          {done.warnings.map((warning) => (
            <p key={warning} className="text-amber-700 dark:text-amber-300">
              {warning}
            </p>
          ))}
          <a
            className="mt-2 inline-block font-semibold text-lx-accent-text hover:underline"
            href={`/projects/${done.projectId}`}
          >
            {t('projectRestore.open')}
          </a>
        </div>
      )}
    </section>
  );
}
