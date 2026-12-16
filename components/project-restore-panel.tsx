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
      className="mx-auto mt-10 max-w-3xl border-t border-slate-200 pt-6"
      aria-labelledby="project-restore-title"
    >
      <h2 id="project-restore-title" className="text-xl font-semibold text-slate-900">
        {t('projectRestore.title')}
      </h2>
      <p className="mt-1 text-sm text-slate-600">{t('projectRestore.intro')}</p>
      <label className="mt-4 block text-sm text-slate-800">
        <span className="mb-1 block font-medium">{t('projectRestore.file')}</span>
        <input
          type="file"
          accept=".zip,application/zip"
          data-testid="project-restore-file"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <label className="mt-4 block text-sm text-slate-800">
        <span className="mb-1 block font-medium">{t('projectRestore.name')}</span>
        <input
          type="text"
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
          className="w-full rounded border border-slate-300 px-2 py-1"
        />
        <span className="mt-1 block text-slate-600">{t('projectRestore.nameHint')}</span>
      </label>
      <button
        type="button"
        disabled={!file || busy}
        onClick={() => void restore()}
        className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {busy ? t('projectRestore.restoring') : t('projectRestore.restore')}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      {done && (
        <div role="status" className="mt-3 text-sm text-slate-800">
          <p>
            {t('projectRestore.done', {
              name: done.name,
              keys: done.counts.keys,
              translations: done.counts.translations,
              screenshots: done.counts.screenshots,
            })}
          </p>
          {done.warnings.map((warning) => (
            <p key={warning} className="text-amber-700">
              {warning}
            </p>
          ))}
          <a
            className="mt-2 inline-block font-semibold text-lx-accent"
            href={`/projects/${done.projectId}`}
          >
            {t('projectRestore.open')}
          </a>
        </div>
      )}
    </section>
  );
}
