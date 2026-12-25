'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

type Entry = {
  namespace: string;
  key: string;
  value: string;
  language: string | null;
};

type ParsedFile = {
  filename: string;
  format: string;
  language: string | null;
  namespace: string | null;
  entries: Entry[];
  warnings: { message: string }[];
};

type Parsed = {
  format: string | null;
  language: string | null;
  namespace: string | null;
  files: ParsedFile[];
};

type PreviewRow = {
  namespace: string;
  key: string;
  language: string;
  value: string;
  state: 'new' | 'changed' | 'equal' | 'conflict';
  current: string | null;
};

type Counts = { new: number; changed: number; equal: number; conflict: number };

const STATE_KEY = {
  new: 'importFile.stateNew',
  changed: 'importFile.stateChanged',
  equal: 'importFile.stateEqual',
  conflict: 'importFile.stateConflict',
} as const;

export function ImportFileLink({ projectId }: { projectId: string }) {
  const { t } = useTranslation('auth');
  return (
    <p className="mt-4 text-sm">
      <Link
        href={`/projects/${projectId}/import`}
        className="font-medium text-lx-accent hover:underline"
      >
        {t('importFile.open')}
      </Link>
    </p>
  );
}

export function ImportPanel({ projectId, canImport }: { projectId: string; canImport: boolean }) {
  const { t } = useTranslation('auth');
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [language, setLanguage] = useState('');
  const [preview, setPreview] = useState<{ counts: Counts; rows: PreviewRow[] } | null>(null);
  const [strategy, setStrategy] = useState<'overwrite' | 'fill_empty' | 'skip'>('overwrite');
  const [status, setStatus] = useState<'active' | 'draft'>('active');
  const [batchId, setBatchId] = useState<string | null>(null);
  const [applied, setApplied] = useState<{ written: number; skipped: number } | null>(null);
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState<'read' | 'preview' | 'apply' | 'undo' | null>(null);
  const [error, setError] = useState('');

  if (!canImport) {
    return (
      <p role="status" className="text-sm text-slate-700 dark:text-slate-200">
        {t('importFile.forbidden')}
      </p>
    );
  }

  const entries = parsed?.files.flatMap((item) => item.entries) ?? [];
  const needsLanguage = entries.some((entry) => !entry.language);

  async function post(url: string, body: BodyInit, kind: NonNullable<typeof busy>) {
    setBusy(kind);
    setError('');
    try {
      const res = await fetch(url, { method: 'POST', body });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || t('importFile.failed'));
      return data as Record<string, unknown>;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('importFile.failed'));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function read(event: FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    const body = new FormData();
    body.set('file', file);
    const path = file.webkitRelativePath;
    if (path) body.set('path', path);
    const data = await post(`/api/projects/${projectId}/import/parse`, body, 'read');
    if (!data) return;
    setParsed(data as Parsed);
    setPreview(null);
    setBatchId(null);
    setApplied(null);
    setUndone(false);
    setLanguage('');
  }

  async function compare() {
    if (!parsed || busy) return;
    const data = await post(
      `/api/projects/${projectId}/import/preview`,
      JSON.stringify({ entries, language: language.trim() || undefined }),
      'preview',
    );
    if (!data) return;
    setPreview({ counts: data.counts as Counts, rows: data.rows as PreviewRow[] });
  }

  async function apply() {
    if (!parsed || !preview || busy) return;
    const data = await post(
      `/api/projects/${projectId}/import/apply`,
      JSON.stringify({
        entries,
        language: language.trim() || undefined,
        strategy,
        contentStatus: status,
        filename: file?.name,
        format: parsed.format,
      }),
      'apply',
    );
    if (!data) return;
    setBatchId(String(data.batchId ?? ''));
    setApplied({ written: Number(data.written ?? 0), skipped: Number(data.skipped ?? 0) });
  }

  async function undo() {
    if (!batchId || busy) return;
    const data = await post(`/api/projects/${projectId}/import/${batchId}/undo`, '{}', 'undo');
    if (!data) return;
    setUndone(true);
  }

  const detected =
    parsed && parsed.language && parsed.namespace
      ? t('importFile.detected', {
          format: parsed.format ?? parsed.files[0]?.format,
          language: parsed.language,
          namespace: parsed.namespace,
        })
      : parsed
        ? t('importFile.detectedMixed', { format: parsed.format ?? parsed.files[0]?.format ?? '' })
        : '';

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-lx-ink">
        {t('importFile.title')}
      </h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('importFile.intro')}</p>

      <form onSubmit={(event) => void read(event)} className="mt-6 flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-800 dark:text-lx-ink">
          <span className="mb-1 block font-medium">{t('importFile.file')}</span>
          <input
            type="file"
            data-testid="import-file"
            className="block text-sm"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <button
          type="submit"
          disabled={!file || busy !== null}
          className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
        >
          {busy === 'read' ? t('importFile.reading') : t('importFile.read')}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {parsed && (
        <section className="mt-6" aria-labelledby="import-detected">
          <h2
            id="import-detected"
            className="text-sm font-semibold text-slate-900 dark:text-lx-ink"
          >
            {detected}
          </h2>
          {parsed.files.some((item) => item.warnings.length > 0) && (
            <div className="mt-2">
              <h3 className="text-sm font-medium text-slate-800 dark:text-lx-ink">
                {t('importFile.warnings')}
              </h3>
              <ul className="mt-1 list-disc pl-5 text-sm text-slate-700 dark:text-slate-200">
                {parsed.files.flatMap((item) =>
                  item.warnings
                    .slice(0, 8)
                    .map((warning, index) => (
                      <li key={`${item.filename}-${index}`}>{warning.message}</li>
                    )),
                )}
              </ul>
            </div>
          )}
          {entries.length === 0 ? (
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
              {t('importFile.empty')}
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              {needsLanguage && (
                <label className="text-sm text-slate-800 dark:text-lx-ink">
                  <span className="mb-1 block font-medium">{t('importFile.language')}</span>
                  <input
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1"
                    data-testid="import-language"
                  />
                </label>
              )}
              <button
                type="button"
                disabled={busy !== null || (needsLanguage && !language.trim())}
                onClick={() => void compare()}
                className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-4 py-2 text-sm font-semibold text-slate-900 dark:text-lx-ink disabled:opacity-40"
              >
                {busy === 'preview' ? t('importFile.previewing') : t('importFile.preview')}
              </button>
            </div>
          )}
        </section>
      )}

      {preview && (
        <section className="mt-6" aria-labelledby="import-preview">
          <h2 id="import-preview" className="text-sm font-semibold text-slate-900 dark:text-lx-ink">
            {t('importFile.counts', preview.counts)}
          </h2>
          <table className="mt-3 w-full text-left text-sm">
            <caption className="sr-only">{t('importFile.sample')}</caption>
            <thead>
              <tr className="border-b border-slate-200 dark:border-lx-line text-slate-600 dark:text-slate-300">
                <th scope="col" className="py-1 pr-2 font-medium">
                  {t('importFile.columnKey')}
                </th>
                <th scope="col" className="py-1 pr-2 font-medium">
                  {t('importFile.columnState')}
                </th>
                <th scope="col" className="py-1 font-medium">
                  {t('importFile.columnValue')}
                </th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.slice(0, 8).map((row) => (
                <tr
                  key={`${row.namespace}:${row.key}:${row.language}`}
                  className="border-b border-slate-100 dark:border-lx-line"
                >
                  <th scope="row" className="py-1 pr-2 font-normal text-slate-900 dark:text-lx-ink">
                    {row.namespace}:{row.key}
                    <span className="ml-2 text-slate-600 dark:text-slate-300">{row.language}</span>
                  </th>
                  <td className="py-1 pr-2 text-slate-700 dark:text-slate-200">
                    {t(STATE_KEY[row.state])}
                  </td>
                  <td className="py-1 text-slate-700 dark:text-slate-200">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <fieldset className="mt-4" disabled={busy !== null || Boolean(applied)}>
            <legend className="text-sm font-medium text-slate-900 dark:text-lx-ink">
              {t('importFile.strategy')}
            </legend>
            {(
              [
                ['overwrite', 'importFile.overwrite'],
                ['fill_empty', 'importFile.fillEmpty'],
                ['skip', 'importFile.skip'],
              ] as const
            ).map(([value, key]) => (
              <label
                key={value}
                className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink"
              >
                <input
                  type="radio"
                  name="import-strategy"
                  value={value}
                  checked={strategy === value}
                  onChange={() => setStrategy(value)}
                />
                {t(key)}
              </label>
            ))}
          </fieldset>

          <fieldset className="mt-4" disabled={busy !== null || Boolean(applied)}>
            <legend className="text-sm font-medium text-slate-900 dark:text-lx-ink">
              {t('importFile.status')}
            </legend>
            {(
              [
                ['active', 'importFile.active'],
                ['draft', 'importFile.draft'],
              ] as const
            ).map(([value, key]) => (
              <label
                key={value}
                className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink"
              >
                <input
                  type="radio"
                  name="import-status"
                  value={value}
                  checked={status === value}
                  onChange={() => setStatus(value)}
                />
                {t(key)}
              </label>
            ))}
          </fieldset>

          {!applied && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void apply()}
              className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
            >
              {busy === 'apply' ? t('importFile.applying') : t('importFile.apply')}
            </button>
          )}
          {applied && (
            <p className="mt-4 text-sm text-slate-800 dark:text-lx-ink" role="status">
              {t('importFile.applied', applied)}
            </p>
          )}
          {applied && batchId && !undone && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void undo()}
              className="mt-3 rounded-lg border border-slate-300 dark:border-lx-line-strong px-4 py-2 text-sm font-semibold text-slate-900 dark:text-lx-ink disabled:opacity-40"
            >
              {busy === 'undo' ? t('importFile.undoing') : t('importFile.undo')}
            </button>
          )}
          {undone && (
            <p className="mt-3 text-sm text-slate-800 dark:text-lx-ink" role="status">
              {t('importFile.undone')}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
