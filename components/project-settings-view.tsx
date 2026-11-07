'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import Link from 'next/link';
import { ApiKeysManager } from '@/components/api-keys-manager';
import { ProjectWebhooksPanel } from '@/components/project-webhooks-panel';

/**
 * Curated BCP-47 list for project reference-language picker.
 * Locize-style: one reference language = where defaultValues / saveMissing land
 * and where AI translate reads FROM.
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
  referenceLng,
  languageCount,
}: {
  projectId: string;
  projectName: string;
  referenceLng: string;
  languageCount: number;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [ref, setRef] = useState(referenceLng);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const dirty = ref !== referenceLng;

  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const res = await fetch(`/api/v1/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // Canonical field is referenceLng (Locize / LexiSync standard).
        // sourceLanguage is accepted as a deprecated alias by the API and mirrored.
        body: JSON.stringify({ referenceLng: ref }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error?.message || body.error || 'Failed to save');
      setMsg(
        t('projectSettings.saved', {
          defaultValue: 'Saved. saveMissing and AI translate now use this reference language.',
        }),
      );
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
        <Link href={`/projects/${projectId}`} className="text-sm text-sky-600">
          ← {t('projectSettings.backToEditor', { defaultValue: 'Catalog editor' })}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
          {t('projectSettings.title', { defaultValue: 'Project settings' })}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{projectName}</p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="font-semibold text-slate-900">
          {t('projectSettings.languages.title', { defaultValue: 'Reference language' })}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {t('projectSettings.languages.subtitle', {
            defaultValue:
              'The reference language is the project source of truth (Locize-style). defaultValues from saveMissing land here, and AI translate always runs FROM this language TO your targets.',
          })}
        </p>

        <div className="mt-6 max-w-md">
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">
              {t('projectSettings.referenceLng', { defaultValue: 'Reference language' })}
            </span>
            <select
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            >
              {/* Keep current value visible even if not in curated list */}
              {!BCP47_OPTIONS.some((o) => o.code === ref) && ref ? (
                <option value={ref}>{ref}</option>
              ) : null}
              {BCP47_OPTIONS.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name} ({o.code})
                </option>
              ))}
            </select>
          </label>
        </div>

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
                'CLI: `lexisync config set reference-language <code>` so your client matches this project (alias: source-language).',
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

      <p className="mt-4 text-sm text-slate-500">
        {t('projectSettings.intelligenceNote', {
          defaultValue:
            'Manage auto-translate policy, style guide, glossary, and jobs in the catalog editor.',
        })}{' '}
        <Link
          href={`/projects/${projectId}?tab=intelligence`}
          className="font-medium text-sky-600 hover:underline"
        >
          {t('projectSettings.openIntelligence', {
            defaultValue: 'Open catalog → Intelligence tab',
          })}
        </Link>
      </p>
      <ApiKeysManager projectId={projectId} />
      <ProjectWebhooksPanel projectId={projectId} />
      <div data-testid="danger-zone" className="mt-8 border-t border-rose-200 pt-6">
        <h2 className="text-base font-semibold text-rose-700">Danger zone</h2>
        <p className="mt-1 text-sm text-slate-500">Irreversible actions that affect this project and all its data.</p>
        <div data-testid="danger-zone-card" className="mt-4 flex flex-col gap-3 rounded-lg border border-rose-200 bg-rose-50/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium text-slate-900">Delete this project</p>
            <p className="text-sm text-slate-600">
              Permanently remove this project, all keys, translations, versions, and CDN artifacts. This cannot be undone.
            </p>
          </div>
          <button
            data-testid="delete-project-button"
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Delete project
          </button>
        </div>
      </div>

      {deleteOpen && (
        <div data-testid="delete-project-dialog" role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40">
          <div className="w-full max-w-md rounded-xl bg-white p-6">
            <h3 className="text-lg font-semibold text-slate-900">Delete project '{projectName}'?</h3>
            <ul className="mt-3 list-disc pl-5 text-sm text-rose-700">
              <li>All keys and translations will be permanently deleted.</li>
              <li>All published versions and CDN artifacts will be removed.</li>
              <li>Team members will lose access.</li>
              <li>This action cannot be undone.</li>
            </ul>
            <p className="mt-4 text-sm text-slate-600">Type {projectName} to confirm</p>
            <input
              data-testid="delete-confirm-input"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder="Project name"
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              autoFocus
            />
            {deleteError && <p className="mt-2 text-sm text-red-600">{deleteError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                data-testid="delete-cancel-button"
                type="button"
                disabled={deleting}
                onClick={() => { setDeleteOpen(false); setConfirmName(''); setDeleteError(''); }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
              >
                Cancel
              </button>
              <button
                data-testid="delete-confirm-button"
                type="button"
                disabled={deleting || confirmName !== projectName}
                onClick={async () => {
                  setDeleting(true);
                  setDeleteError('');
                  try {
                    const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
                    if (!res.ok) throw new Error('Failed to delete project');
                    router.push('/');
                    router.refresh();
                  } catch (e) {
                    setDeleteError(e instanceof Error ? e.message : 'Failed to delete project');
                    setDeleting(false);
                  }
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-rose-300"
              >
                {deleting ? 'Deleting…' : 'Delete project'}
              </button>
            </div>
            {deleting && <p data-testid="delete-progress" className="mt-2 text-sm text-slate-500">Deletion in progress</p>}
          </div>
        </div>
      )}
    </div>
  );
}
