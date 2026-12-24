'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import Link from 'next/link';
import { ApiKeysManager } from '@/components/api-keys-manager';
import { ProjectWebhooksPanel } from '@/components/project-webhooks-panel';
import { ProjectBackupPanel } from '@/components/project-backup-panel';
import { LanguageMultiSelect } from '@/components/language-multiselect';
import { LanguageReviewRequired } from '@/components/language-review-required';
import { ReviewQueueThreshold } from '@/components/review-queue-threshold';
import { ImportFileLink } from '@/components/import-panel';
import { TmGlossaryLink } from '@/components/tm-glossary-panel';
import { ProjectTabHeader } from '@/components/editor/project-tabs';
import { ContentVariantsPanel } from '@/components/content-variants-panel';
import {
  Archive,
  KeyRound,
  Languages,
  Layers,
  Settings,
  TriangleAlert,
  Webhook,
} from 'lucide-react';
import {
  SettingsLayout,
  useSettingsSection,
  type SettingsSectionDef,
} from '@/components/settings/settings-layout';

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
  languages = [],
  reviewQueueThreshold = null,
  canManageProject = false,
  initialSection,
}: {
  projectId: string;
  projectName: string;
  referenceLng: string;
  languageCount: number;
  languages?: { code: string; name: string; isSource: boolean; reviewRequired?: boolean }[];
  reviewQueueThreshold?: number | null;
  /** project.manage: same gate as the backup panel on the import page and GET /backup. */
  canManageProject?: boolean;
  /** Value of ?section= from the URL. */
  initialSection?: string;
}) {
  const { t } = useTranslation();
  const { t: tNav } = useTranslation('auth');
  const iconCls = 'h-4 w-4';
  const sections: SettingsSectionDef[] = [
    { key: 'general', label: tNav('settingsNav.general'), icon: <Settings className={iconCls} /> },
    {
      key: 'languages',
      label: tNav('settingsNav.languages'),
      icon: <Languages className={iconCls} />,
      group: tNav('settingsNav.groupContent'),
    },
    {
      key: 'variants',
      label: tNav('settingsNav.contentVariants'),
      icon: <Layers className={iconCls} />,
      group: tNav('settingsNav.groupContent'),
    },
    {
      key: 'api-keys',
      label: tNav('settingsNav.apiKeys'),
      icon: <KeyRound className={iconCls} />,
      group: tNav('settingsNav.groupIntegrations'),
    },
    {
      key: 'webhooks',
      label: tNav('settingsNav.webhooks'),
      icon: <Webhook className={iconCls} />,
      group: tNav('settingsNav.groupIntegrations'),
    },
    ...(canManageProject
      ? [
          {
            key: 'backup',
            label: tNav('settingsNav.backup'),
            icon: <Archive className={iconCls} />,
            group: tNav('settingsNav.groupData'),
          },
        ]
      : []),
    {
      key: 'danger',
      label: tNav('settingsNav.danger'),
      icon: <TriangleAlert className={iconCls} />,
      group: tNav('settingsNav.groupDanger'),
    },
  ];
  const [section, selectSection] = useSettingsSection(
    sections,
    initialSection,
    '/projects/' + projectId + '/settings',
  );
  const router = useRouter();
  const [ref, setRef] = useState(referenceLng);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [langPick, setLangPick] = useState<string[]>([]);
  const [removeLang, setRemoveLang] = useState<{ code: string; name: string } | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState('');
  const [langBusy, setLangBusy] = useState(false);
  const [langMsg, setLangMsg] = useState('');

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
    <div className="flex min-h-0 flex-col">
      <ProjectTabHeader projectId={projectId} projectName={projectName} active="settings" />
      <div
        id="project-settings-main"
        data-testid="project-settings-main"
        aria-labelledby="project-settings-title"
        className="w-full"
      >
        <SettingsLayout
          title={t('projectSettings.title', { defaultValue: 'Project settings' })}
          titleId="project-settings-title"
          navLabel={tNav('settingsNav.projectNavLabel')}
          mobileLabel={tNav('settingsNav.mobileLabel')}
          sections={sections}
          active={section}
          onSelect={selectSection}
        >
          {section === 'general' && (
            <>
              <section className="rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6">
                <h2 className="font-semibold text-lx-ink">
                  {t('projectSettings.languages.title', { defaultValue: 'Reference language' })}
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  {t('projectSettings.languages.subtitle', {
                    defaultValue:
                      'The reference language is the project source of truth (Locize-style). defaultValues from saveMissing land here, and AI translate always runs FROM this language TO your targets.',
                  })}
                </p>

                <div className="mt-6 max-w-md">
                  <label className="block">
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t('projectSettings.referenceLng', { defaultValue: 'Reference language' })}
                    </span>
                    <select
                      value={ref}
                      onChange={(e) => setRef(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-lx-accent-soft"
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

                <div className="mt-4 rounded-lg border border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-3 text-xs text-lx-ink-muted">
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

                {msg && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-4 text-sm text-emerald-700 dark:text-emerald-300"
                  >
                    {msg}
                  </p>
                )}
                {error && (
                  <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
                    {error}
                  </p>
                )}

                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={!dirty || busy}
                    onClick={() => {
                      setRef(referenceLng);
                      setMsg('');
                      setError('');
                    }}
                    className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink-muted disabled:opacity-40"
                  >
                    {t('projectSettings.cancel', { defaultValue: 'Cancel' })}
                  </button>
                  <button
                    type="button"
                    disabled={!dirty || busy}
                    onClick={save}
                    className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-white hover:bg-lx-accent disabled:opacity-40"
                  >
                    {busy
                      ? t('projectSettings.saving', { defaultValue: 'Saving…' })
                      : t('projectSettings.save', { defaultValue: 'Save changes' })}
                  </button>
                </div>
              </section>

              <ReviewQueueThreshold projectId={projectId} initial={reviewQueueThreshold} />

              <ImportFileLink projectId={projectId} />

              <TmGlossaryLink projectId={projectId} />

              <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
                {t('projectSettings.intelligenceNote', {
                  defaultValue:
                    'Manage auto-translate policy, style guide, glossary, and jobs in the catalog editor.',
                })}{' '}
                <Link
                  href={`/projects/${projectId}?tab=intelligence`}
                  className="font-medium text-lx-accent hover:underline"
                >
                  {t('projectSettings.openIntelligence', {
                    defaultValue: 'Open catalog → Intelligence tab',
                  })}
                </Link>
              </p>
            </>
          )}
          {section === 'variants' && <ContentVariantsPanel projectId={projectId} />}

          {section === 'languages' && (
            <section
              data-testid="manage-languages-card"
              className="mt-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 sm:p-6"
            >
              <h2 className="text-base font-semibold">
                {t('settings.languages.title', { defaultValue: 'Manage project languages' })}
              </h2>
              {langMsg && (
                <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-300">{langMsg}</p>
              )}
              <div className="mt-4 grid gap-6 sm:grid-cols-2">
                <ul className="space-y-2">
                  {languages.map((l) => (
                    <li
                      key={l.code}
                      data-testid="language-row"
                      className="flex items-center justify-between rounded-lg border border-lx-line px-3 py-2 text-sm"
                    >
                      <span className="font-mono">
                        {l.code}{' '}
                        <span className="text-slate-600 dark:text-slate-300">{l.name}</span>
                      </span>
                      {!l.isSource && (
                        <LanguageReviewRequired
                          projectId={projectId}
                          code={l.code}
                          initial={l.reviewRequired === true}
                        />
                      )}
                      {l.isSource ? (
                        <span className="rounded bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 text-xs text-sky-700 dark:text-sky-300">
                          Source
                        </span>
                      ) : (
                        <button
                          data-testid="remove-language-button"
                          type="button"
                          onClick={() => {
                            setRemoveLang(l);
                            setRemoveConfirm('');
                          }}
                          className="text-rose-600 dark:text-rose-300"
                        >
                          Remove
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <div>
                  <label className="text-xs text-slate-600 dark:text-slate-300">Add language</label>
                  <div className="mt-1">
                    <LanguageMultiSelect
                      value={langPick}
                      onChange={setLangPick}
                      exclude={languages.map((l) => l.code)}
                    />
                  </div>
                  <button
                    data-testid="add-language-button"
                    type="button"
                    disabled={!langPick.length || langBusy}
                    onClick={async () => {
                      setLangBusy(true);
                      try {
                        for (const code of langPick) {
                          await fetch(`/api/projects/${projectId}/languages`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ code }),
                          });
                        }
                        setLangMsg('Languages added.');
                        window.location.reload();
                      } finally {
                        setLangBusy(false);
                      }
                    }}
                    className="mt-3 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Add ({langPick.length})
                  </button>
                </div>
              </div>
            </section>
          )}

          {removeLang && (
            <div
              data-testid="remove-language-dialog"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40"
            >
              <div className="w-full max-w-md rounded-xl bg-white dark:bg-lx-surface p-6">
                <h3 className="text-lg font-semibold">Remove language '{removeLang.name}'?</h3>
                <p className="mt-2 text-sm text-rose-600 dark:text-rose-300">
                  All translations for {removeLang.code} will be permanently deleted.
                </p>
                <input
                  data-testid="remove-language-input"
                  value={removeConfirm}
                  onChange={(e) => setRemoveConfirm(e.target.value)}
                  placeholder={removeLang.code}
                  className="mt-3 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
                />
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    data-testid="remove-language-cancel"
                    type="button"
                    onClick={() => setRemoveLang(null)}
                    className="rounded-lg border border-slate-200 dark:border-lx-line px-4 py-2 text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    data-testid="remove-language-confirm"
                    type="button"
                    disabled={removeConfirm !== removeLang.code || langBusy}
                    onClick={async () => {
                      setLangBusy(true);
                      try {
                        await fetch(`/api/projects/${projectId}/languages`, {
                          method: 'DELETE',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ code: removeLang.code }),
                        });
                        window.location.reload();
                      } finally {
                        setLangBusy(false);
                      }
                    }}
                    className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </div>
          )}

          {section === 'api-keys' && <ApiKeysManager projectId={projectId} />}
          {section === 'webhooks' && <ProjectWebhooksPanel projectId={projectId} />}
          {section === 'backup' && canManageProject && <ProjectBackupPanel projectId={projectId} />}
          {section === 'danger' && (
            <div
              data-testid="danger-zone"
              className="mt-8 border-t border-rose-200 dark:border-rose-800/60 pt-6"
            >
              <h2 className="text-base font-semibold text-rose-700 dark:text-rose-300">
                Danger zone
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Irreversible actions that affect this project and all its data.
              </p>
              <div
                data-testid="danger-zone-card"
                className="mt-4 flex flex-col gap-3 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50/40 dark:bg-rose-950/40 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-lx-ink">Delete this project</p>
                  <p className="text-sm text-lx-ink-muted">
                    Permanently remove this project, all keys, translations, versions, and CDN
                    artifacts. This cannot be undone.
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
          )}

          {deleteOpen && (
            <div
              data-testid="delete-project-dialog"
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60"
            >
              <div className="w-full max-w-md rounded-xl bg-white dark:bg-lx-surface p-6">
                <h3 className="text-lg font-semibold text-lx-ink">
                  Delete project '{projectName}'?
                </h3>
                <ul className="mt-3 list-disc pl-5 text-sm text-rose-700 dark:text-rose-300">
                  <li>All keys and translations will be permanently deleted.</li>
                  <li>All published versions and CDN artifacts will be removed.</li>
                  <li>Team members will lose access.</li>
                  <li>This action cannot be undone.</li>
                </ul>
                <p className="mt-4 text-sm text-lx-ink-muted">Type {projectName} to confirm</p>
                <input
                  data-testid="delete-confirm-input"
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder="Project name"
                  aria-describedby={deleteError ? 'delete-project-error' : undefined}
                  aria-invalid={deleteError ? true : undefined}
                  className="mt-2 w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2"
                  autoFocus
                />
                {deleteError && (
                  <p
                    id="delete-project-error"
                    role="alert"
                    className="mt-2 text-sm text-red-600 dark:text-red-300"
                  >
                    {deleteError}
                  </p>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    data-testid="delete-cancel-button"
                    type="button"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteOpen(false);
                      setConfirmName('');
                      setDeleteError('');
                    }}
                    className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink-muted"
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
                {deleting && (
                  <p
                    data-testid="delete-progress"
                    className="mt-2 text-sm text-slate-600 dark:text-slate-300"
                  >
                    Deletion in progress
                  </p>
                )}
              </div>
            </div>
          )}
        </SettingsLayout>
      </div>
    </div>
  );
}
