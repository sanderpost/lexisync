'use client';

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Link from 'next/link';

/**
 * Curated BCP-47 list for project source-language picker.
 * Limited to options a real customer project might use; not exhaustive.
 */
const BCP47_OPTIONS: { code: string; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'en-US', name: 'English (US)' },
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'nl-NL', name: 'Nederlands (NL)' },
  { code: 'nl-BE', name: 'Nederlands (BE)' },
  { code: 'de', name: 'Deutsch' },
  { code: 'de-DE', name: 'Deutsch (DE)' },
  { code: 'fr', name: 'Français' },
  { code: 'fr-FR', name: 'Français (FR)' },
  { code: 'es', name: 'Español' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' },
  { code: 'pt-BR', name: 'Português (BR)' },
  { code: 'da', name: 'Dansk' },
  { code: 'sv', name: 'Svenska' },
  { code: 'nb', name: 'Norsk (Bokmål)' },
  { code: 'pl', name: 'Polski' },
  { code: 'cs', name: 'Čeština' },
  { code: 'ro', name: 'Română' },
  { code: 'hu', name: 'Magyar' },
  { code: 'fi', name: 'Suomi' },
  { code: 'el', name: 'Ελληνικά' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'ru', name: 'Русский' },
  { code: 'uk', name: 'Українська' },
  { code: 'ar', name: 'العربية' },
  { code: 'he', name: 'עברית' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh', name: '中文' },
  { code: 'zh-CN', name: '中文 (简体)' },
  { code: 'zh-TW', name: '中文 (繁體)' },
];

export function ProjectSettingsView({
  projectId,
  projectName,
  sourceLanguage,
  referenceLng,
  languageCount,
}: {
  projectId: string;
  projectName: string;
  sourceLanguage: string;
  referenceLng: string;
  languageCount: number;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState(sourceLanguage);
  const [ref, setRef] = useState(referenceLng);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const dirty = source !== sourceLanguage || ref !== referenceLng;

  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const res = await fetch(`/api/v1/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceLanguage: source, referenceLng: ref }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error?.message || body.error || 'Failed to save');
      setMsg(t('projectSettings.saved', { defaultValue: 'Saved. AI translations and saveMissing now use the source language.' }));
      // Reload to reflect everything cascaded
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <Link
          href={`/dashboard/projects/${projectId}`}
          className="text-sm text-sky-600"
        >
          ← {t('projectSettings.backToEditor', { defaultValue: 'Catalog editor' })}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
          {t('projectSettings.title', { defaultValue: 'Project settings' })}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {projectName}
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="font-semibold text-slate-900">
          {t('projectSettings.languages.title', { defaultValue: 'Languages' })}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {t('projectSettings.languages.subtitle', {
            defaultValue:
              'Source language is where defaultValues land via saveMissing. AI translate always runs FROM source language TO target languages. Reference language is the legacy fallback for older projects.',
          })}
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">
              {t('projectSettings.sourceLanguage', { defaultValue: 'Source language' })}
            </span>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            >
              {BCP47_OPTIONS.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name} ({o.code})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-sm font-medium text-slate-700">
              {t('projectSettings.referenceLng', { defaultValue: 'Reference language' })}
            </span>
            <select
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            >
              {BCP47_OPTIONS.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name} ({o.code})
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              {t('projectSettings.referenceLngHint', {
                defaultValue: 'Legacy alias. Defaults to source language for new projects.',
              })}
            </p>
          </label>
        </div>

        {source !== ref && (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {t('projectSettings.mismatchHint', {
              defaultValue:
                'Source and reference are different. Source language is the canonical anchor for saveMissing and AI; reference only stays for the legacy read path.',
            })}
          </p>
        )}

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <p>
            {t('projectSettings.languages.note', {
              defaultValue: 'Currently enabled: {{count}} languages',
              count: languageCount,
            })}
          </p>
          <p className="mt-1">
            {t('projectSettings.cliNote', {
              defaultValue:
                'CLI alignment: run `lexisync config set source-language <code>` so your client app matches the platform.',
            })}
          </p>
        </div>

        {msg && <p className="mt-4 text-sm text-emerald-700">{msg}</p>}
        {error && <p className="mt-4 text-sm text-red-700">{error}</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={!dirty || busy}
            onClick={() => {
              setSource(sourceLanguage);
              setRef(referenceLng);
              setMsg('');
              setError('');
            }}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 disabled:opacity-40"
          >
            {t('projectSettings.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            disabled={!dirty || busy}
            onClick={save}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            {busy
              ? t('projectSettings.saving', { defaultValue: 'Saving…' })
              : t('projectSettings.save', { defaultValue: 'Save changes' })}
          </button>
        </div>
      </section>
    </div>
  );
}
