'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Language = { code: string; name: string };

export function ExportPanel({
  projectId,
  formats,
  languages,
  namespaces,
}: {
  projectId: string;
  formats: readonly string[];
  languages: readonly Language[];
  namespaces: readonly string[];
}) {
  const { t } = useTranslation('auth');
  const [format, setFormat] = useState(formats[0] ?? 'json-nested');
  const [langs, setLangs] = useState<string[]>(languages.map((language) => language.code));
  const [names, setNames] = useState<string[]>([...namespaces]);
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [zip, setZip] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function toggle(list: string[], value: string, set: (next: string[]) => void) {
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  async function download() {
    if (busy) return;
    setBusy(true);
    setError('');
    const params = new URLSearchParams();
    params.set('format', format);
    params.set('zip', zip ? '1' : '0');
    if (onlyApproved) params.set('onlyApproved', '1');
    for (const code of langs) params.append('language', code);
    for (const name of names) params.append('namespace', name);
    try {
      const res = await fetch(`/api/projects/${projectId}/export?${params}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || t('exportFile.failed'));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const disposition = res.headers.get('content-disposition') || '';
      const named = /filename="([^"]+)"/.exec(disposition);
      link.download = named?.[1] || (zip ? 'catalog.zip' : 'catalog.json');
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('exportFile.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mx-auto mt-10 max-w-3xl border-t border-slate-200 dark:border-lx-line pt-6"
      aria-labelledby="export-title"
    >
      <h2 id="export-title" className="text-xl font-semibold text-slate-900 dark:text-lx-ink">
        {t('exportFile.title')}
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('exportFile.intro')}</p>

      <label className="mt-4 block text-sm text-slate-800 dark:text-lx-ink">
        <span className="mb-1 block font-medium">{t('exportFile.format')}</span>
        <select
          value={format}
          onChange={(event) => setFormat(event.target.value)}
          className="rounded border border-slate-300 dark:border-lx-line-strong px-2 py-1"
          data-testid="export-format"
        >
          {formats.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="mt-4">
        <legend className="text-sm font-medium text-slate-900 dark:text-lx-ink">
          {t('exportFile.languages')}
        </legend>
        {languages.map((language) => (
          <label
            key={language.code}
            className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink"
          >
            <input
              type="checkbox"
              checked={langs.includes(language.code)}
              onChange={() => toggle(langs, language.code, setLangs)}
            />
            {language.name} ({language.code})
          </label>
        ))}
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-sm font-medium text-slate-900 dark:text-lx-ink">
          {t('exportFile.namespaces')}
        </legend>
        {namespaces.map((name) => (
          <label
            key={name}
            className="mt-1 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink"
          >
            <input
              type="checkbox"
              checked={names.includes(name)}
              onChange={() => toggle(names, name, setNames)}
            />
            {name}
          </label>
        ))}
      </fieldset>

      <label className="mt-4 flex items-start gap-2 text-sm text-slate-800 dark:text-lx-ink">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={onlyApproved}
          onChange={(event) => setOnlyApproved(event.target.checked)}
          data-testid="export-only-approved"
        />
        <span>
          <span className="font-medium">{t('exportFile.onlyApproved')}</span>
          <span className="block text-slate-600 dark:text-slate-300">
            {t('exportFile.onlyApprovedHint')}
          </span>
        </span>
      </label>

      <label className="mt-3 flex items-center gap-2 text-sm text-slate-800 dark:text-lx-ink">
        <input
          type="checkbox"
          checked={zip}
          onChange={(event) => setZip(event.target.checked)}
          data-testid="export-zip"
        />
        {t('exportFile.zip')}
      </label>

      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        className="mt-4 rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-40"
      >
        {busy ? t('exportFile.downloading') : t('exportFile.download')}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
