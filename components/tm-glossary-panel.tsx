'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Kind = 'tm' | 'glossary';
type Counts = {
  new: number;
  duplicate: number;
  conflict: number;
  unmapped: number;
  invalid: number;
};
type Sample = {
  sourceLanguage?: string;
  targetLanguage?: string;
  sourceText?: string;
  targetText?: string;
  sourceTerm?: string;
  languageCode?: string | null;
  targetTerm?: string | null;
  kind?: string;
  existingTarget?: string | null;
};
type Preview = {
  format?: string;
  counts: Counts;
  unmappedLanguages: string[];
  warnings: { message: string }[];
  samples: { new: Sample[]; duplicate: Sample[]; conflict: Sample[] };
};
type Applied = { created: number; updated: number };

const MAX_BYTES = 20 * 1024 * 1024;

function ExchangeSection({
  projectId,
  kind,
  canImport,
}: {
  projectId: string;
  kind: Kind;
  canImport: boolean;
}) {
  const { t } = useTranslation('auth');
  const [exportFormat, setExportFormat] = useState<'csv' | 'tbx'>('csv');
  const [file, setFile] = useState<File | null>(null);
  const [importFormat, setImportFormat] = useState<'auto' | 'csv' | 'tbx'>('auto');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [conflict, setConflict] = useState<'skip' | 'overwrite'>('skip');
  const [applied, setApplied] = useState<Applied | null>(null);
  const [busy, setBusy] = useState<'download' | 'preview' | 'import' | null>(null);
  const [error, setError] = useState('');

  const base =
    kind === 'tm' ? `/api/projects/${projectId}/tmx` : `/api/projects/${projectId}/glossary-file`;
  const id = kind === 'tm' ? 'tm' : 'glossary';

  async function download() {
    if (busy) return;
    setBusy('download');
    setError('');
    try {
      const url = kind === 'glossary' ? `${base}?format=${exportFormat}` : base;
      const res = await fetch(url);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || t('tmGlossary.exportFailed'));
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '');
      link.download =
        named?.[1] || (kind === 'tm' ? 'translation-memory.tmx' : `glossary.${exportFormat}`);
      link.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('tmGlossary.exportFailed'));
    } finally {
      setBusy(null);
    }
  }

  async function send(mode: 'preview' | 'import') {
    if (!file || busy) return;
    if (file.size > MAX_BYTES) {
      setError(t('tmGlossary.tooLarge'));
      return;
    }
    setBusy(mode);
    setError('');
    try {
      const content = await file.text();
      const body: Record<string, string> = { content, mode, conflict };
      if (kind === 'glossary' && importFormat !== 'auto') body.format = importFormat;
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || t('tmGlossary.failed'));
      if (mode === 'preview') {
        setPreview(data as unknown as Preview);
        setApplied(null);
      } else {
        setApplied({ created: Number(data.created ?? 0), updated: Number(data.updated ?? 0) });
        setPreview(null);
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('tmGlossary.failed'));
    } finally {
      setBusy(null);
    }
  }

  const rows: { state: 'new' | 'duplicate' | 'conflict'; sample: Sample }[] = preview
    ? (['new', 'duplicate', 'conflict'] as const).flatMap((state) =>
        (preview.samples[state] ?? []).map((sample) => ({ state, sample })),
      )
    : [];

  return (
    <section
      className={
        kind === 'tm' ? 'mt-6' : 'mt-10 border-t border-slate-200 dark:border-lx-line pt-6'
      }
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-900 dark:text-lx-ink">
        {kind === 'tm' ? t('tmGlossary.tmTitle') : t('tmGlossary.glossaryTitle')}
      </h2>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        {kind === 'glossary' && (
          <label className="text-sm text-slate-800 dark:text-lx-ink">
            <span className="mb-1 block font-medium">{t('tmGlossary.exportFormat')}</span>
            <select
              value={exportFormat}
              onChange={(event) => setExportFormat(event.target.value as 'csv' | 'tbx')}
              className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1"
              data-testid="glossary-export-format"
            >
              <option value="csv">CSV</option>
              <option value="tbx">TBX</option>
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void download()}
          disabled={busy !== null}
          className="rounded-lg border border-slate-300 dark:border-lx-line-strong px-4 py-2 text-sm font-semibold text-slate-800 dark:text-lx-ink disabled:opacity-40"
          data-testid={`${id}-download`}
        >
          {busy === 'download'
            ? t('tmGlossary.downloading')
            : kind === 'tm'
              ? t('tmGlossary.tmDownload')
              : t('tmGlossary.glossaryDownload')}
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-800 dark:text-lx-ink">
          <span className="mb-1 block font-medium">
            {kind === 'tm' ? t('tmGlossary.tmFile') : t('tmGlossary.glossaryFile')}
          </span>
          <input
            type="file"
            accept={kind === 'tm' ? '.tmx,.xml' : '.csv,.tbx,.xml'}
            className="block text-sm"
            data-testid={`${id}-file`}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setPreview(null);
              setApplied(null);
              setError('');
            }}
          />
        </label>
        {kind === 'glossary' && (
          <label className="text-sm text-slate-800 dark:text-lx-ink">
            <span className="mb-1 block font-medium">{t('tmGlossary.importFormat')}</span>
            <select
              value={importFormat}
              onChange={(event) => setImportFormat(event.target.value as 'auto' | 'csv' | 'tbx')}
              className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1"
              data-testid="glossary-import-format"
            >
              <option value="auto">{t('tmGlossary.formatAuto')}</option>
              <option value="csv">CSV</option>
              <option value="tbx">TBX</option>
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void send('preview')}
          disabled={!file || busy !== null}
          className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
          data-testid={`${id}-preview`}
        >
          {busy === 'preview' ? t('tmGlossary.previewing') : t('tmGlossary.preview')}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {preview && (
        <div className="mt-5" data-testid={`${id}-preview-result`}>
          <p className="text-sm text-slate-800 dark:text-lx-ink" role="status">
            {t('tmGlossary.counts', {
              new: preview.counts.new,
              duplicate: preview.counts.duplicate,
              conflict: preview.counts.conflict,
              unmapped: preview.counts.unmapped,
              invalid: preview.counts.invalid,
            })}
          </p>
          {preview.unmappedLanguages.length > 0 && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('tmGlossary.unmapped', { languages: preview.unmappedLanguages.join(', ') })}
            </p>
          )}
          {rows.length > 0 && (
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">{t('tmGlossary.sample')}</caption>
              <thead className="text-slate-500 dark:text-slate-400">
                <tr>
                  <th scope="col" className="pb-1 font-medium">
                    {t('tmGlossary.colState')}
                  </th>
                  <th scope="col" className="pb-1 font-medium">
                    {kind === 'tm' ? t('tmGlossary.colSource') : t('tmGlossary.colTerm')}
                  </th>
                  <th scope="col" className="pb-1 font-medium">
                    {t('tmGlossary.colTarget')}
                  </th>
                  <th scope="col" className="pb-1 font-medium">
                    {t('tmGlossary.colLanguage')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ state, sample }, index) => (
                  <tr
                    key={`${state}-${index}`}
                    className="border-t border-slate-100 dark:border-lx-line"
                  >
                    <td className="py-1 pr-2">
                      {state === 'new'
                        ? t('tmGlossary.stateNew')
                        : state === 'duplicate'
                          ? t('tmGlossary.stateDuplicate')
                          : t('tmGlossary.stateConflict')}
                    </td>
                    <td className="py-1 pr-2">
                      {kind === 'tm' ? sample.sourceText : sample.sourceTerm}
                    </td>
                    <td className="py-1 pr-2">
                      {kind === 'tm'
                        ? sample.targetText
                        : sample.kind === 'forbidden'
                          ? t('tmGlossary.forbidden')
                          : sample.targetTerm}
                      {state === 'conflict' && sample.existingTarget !== undefined && (
                        <span className="block text-slate-500 dark:text-slate-400">
                          {t('tmGlossary.stored', { value: sample.existingTarget ?? '' })}
                        </span>
                      )}
                    </td>
                    <td className="py-1">
                      {kind === 'tm'
                        ? `${sample.sourceLanguage ?? ''} → ${sample.targetLanguage ?? ''}`
                        : (sample.languageCode ?? t('tmGlossary.allLanguages'))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview.warnings.length > 0 && (
            <details className="mt-3 text-sm text-slate-700 dark:text-slate-200">
              <summary>{t('tmGlossary.warnings', { count: preview.warnings.length })}</summary>
              <ul className="mt-1 list-disc pl-5">
                {preview.warnings.slice(0, 50).map((warning, index) => (
                  <li key={index}>{warning.message}</li>
                ))}
              </ul>
            </details>
          )}

          {canImport ? (
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <fieldset>
                <legend className="text-sm font-medium text-slate-900 dark:text-lx-ink">
                  {t('tmGlossary.conflict')}
                </legend>
                <label className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink">
                  <input
                    type="radio"
                    name={`${id}-conflict`}
                    checked={conflict === 'skip'}
                    onChange={() => setConflict('skip')}
                  />
                  {t('tmGlossary.skip')}
                </label>
                <label className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink">
                  <input
                    type="radio"
                    name={`${id}-conflict`}
                    checked={conflict === 'overwrite'}
                    onChange={() => setConflict('overwrite')}
                    data-testid={`${id}-overwrite`}
                  />
                  {t('tmGlossary.overwrite')}
                </label>
              </fieldset>
              <button
                type="button"
                onClick={() => void send('import')}
                disabled={busy !== null}
                className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
                data-testid={`${id}-import`}
              >
                {busy === 'import' ? t('tmGlossary.importing') : t('tmGlossary.import')}
              </button>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-700 dark:text-slate-200" role="status">
              {t('tmGlossary.readOnly')}
            </p>
          )}
        </div>
      )}

      {applied && (
        <p
          className="mt-3 text-sm text-slate-800 dark:text-lx-ink"
          role="status"
          data-testid={`${id}-applied`}
        >
          {t('tmGlossary.applied', { created: applied.created, updated: applied.updated })}
        </p>
      )}
    </section>
  );
}

export function TmGlossaryPanel({
  projectId,
  canImport,
}: {
  projectId: string;
  canImport: boolean;
}) {
  const { t } = useTranslation('auth');
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-lx-ink">
        {t('tmGlossary.title')}
      </h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('tmGlossary.intro')}</p>
      <ExchangeSection projectId={projectId} kind="tm" canImport={canImport} />
      <ExchangeSection projectId={projectId} kind="glossary" canImport={canImport} />
    </div>
  );
}

export function TmGlossaryLink({ projectId }: { projectId: string }) {
  const { t } = useTranslation('auth');
  return (
    <p className="mt-2 text-sm">
      <a
        href={`/projects/${projectId}/memory`}
        className="font-medium text-lx-accent hover:underline"
      >
        {t('tmGlossary.open')}
      </a>
    </p>
  );
}
