'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MembersPanel } from '@/components/members-panel';
import { NotificationPreferencesPanel } from '@/components/notification-preferences-panel';
import { TotpPanel } from '@/components/totp-panel';
import { NotificationTargetsPanel } from '@/components/notification-targets-panel';
import { validateOrgSlug } from '@/lib/org-slug';
import { Bell, KeyRound, Settings, ShieldCheck, TriangleAlert, Users } from 'lucide-react';
import { OrgApiKeys } from '@/components/org-api-keys';
import {
  SettingsLayout,
  useSettingsSection,
  type SettingsSectionDef,
} from '@/components/settings/settings-layout';

export function SettingsView(props: {
  orgName: string;
  slug: string;
  canManageOrg?: boolean;
  /** Value of ?section= from the URL. */
  initialSection?: string;
}) {
  const { t } = useTranslation('dashboard');
  const { t: tAuth } = useTranslation('auth');
  const router = useRouter();
  const canManageOrg = props.canManageOrg ?? true;
  const iconCls = 'h-4 w-4';
  const sections: SettingsSectionDef[] = [
    { key: 'general', label: tAuth('settingsNav.general'), icon: <Settings className={iconCls} /> },
    {
      key: 'members',
      label: tAuth('settingsNav.members'),
      icon: <Users className={iconCls} />,
      group: tAuth('settingsNav.groupAccess'),
    },
    {
      key: 'security',
      label: tAuth('settingsNav.security'),
      icon: <ShieldCheck className={iconCls} />,
      group: tAuth('settingsNav.groupAccess'),
    },
    {
      key: 'api-keys',
      label: tAuth('settingsNav.apiKeys'),
      icon: <KeyRound className={iconCls} />,
      group: tAuth('settingsNav.groupAccess'),
    },
    {
      key: 'notifications',
      label: tAuth('settingsNav.notifications'),
      icon: <Bell className={iconCls} />,
      group: tAuth('settingsNav.groupPreferences'),
    },
    {
      key: 'danger',
      label: tAuth('settingsNav.danger'),
      icon: <TriangleAlert className={iconCls} />,
      group: tAuth('settingsNav.groupDanger'),
    },
  ];
  const [section, selectSection] = useSettingsSection(sections, props.initialSection, '/settings');

  const [savedSlug, setSavedSlug] = useState(props.slug);
  const [slugInput, setSlugInput] = useState(props.slug);
  const [slugBusy, setSlugBusy] = useState(false);
  const [slugError, setSlugError] = useState('');
  const [slugSaved, setSlugSaved] = useState(false);

  const [confirmEmail, setConfirmEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  function mapSlugErrorCode(code?: string, status?: number): string {
    if (code === 'slug_required') return tAuth('orgSlug.errorRequired');
    if (code === 'slug_too_short') return tAuth('orgSlug.errorTooShort');
    if (code === 'slug_too_long') return tAuth('orgSlug.errorTooLong');
    if (code === 'slug_invalid_format') return tAuth('orgSlug.errorInvalidFormat');
    if (code === 'slug_taken' || status === 409) return tAuth('orgSlug.errorTaken');
    if (status === 403) return tAuth('orgSlug.errorForbidden');
    return tAuth('orgSlug.errorGeneric');
  }

  async function saveSlug(e: FormEvent) {
    e.preventDefault();
    setSlugError('');
    setSlugSaved(false);

    const check = validateOrgSlug(slugInput);
    if (!check.ok) {
      setSlugError(mapSlugErrorCode('slug_' + check.code));
      return;
    }
    if (check.slug === savedSlug) {
      setSlugSaved(true);
      return;
    }

    setSlugBusy(true);
    try {
      const res = await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: check.slug }),
      });
      const body = (await res.json().catch(() => ({}))) as { slug?: string; code?: string };
      if (!res.ok) {
        setSlugError(mapSlugErrorCode(body.code, res.status));
        return;
      }
      const updated = body.slug || check.slug;
      setSavedSlug(updated);
      setSlugInput(updated);
      setSlugSaved(true);
      router.refresh();
    } catch {
      setSlugError(tAuth('orgSlug.errorGeneric'));
    } finally {
      setSlugBusy(false);
    }
  }

  async function deleteOrg() {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/org/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmEmail }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not delete organization.');
      router.push('/?deleted=1');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete organization.');
      setBusy(false);
    }
  }

  return (
    <main
      id="settings-main"
      data-testid="settings-main"
      aria-labelledby="settings-title"
      className="w-full"
    >
      <SettingsLayout
        title={t('settings.title', { defaultValue: 'Settings' })}
        titleId="settings-title"
        navLabel={tAuth('settingsNav.orgNavLabel')}
        mobileLabel={tAuth('settingsNav.mobileLabel')}
        sections={sections}
        active={section}
        onSelect={selectSection}
      >
        {section === 'general' && (
          <section className="mb-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6">
            <h2 className="mb-4 font-semibold text-lx-ink">
              {t('settings.orgTitle', { defaultValue: 'Organization' })}
            </h2>
            <dl className="grid gap-4 text-sm">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">
                  {t('settings.name', { defaultValue: 'Name' })}
                </dt>
                <dd className="break-words font-medium text-lx-ink">{props.orgName}</dd>
              </div>
              <div>
                <dt className="mb-1 text-slate-500 dark:text-slate-400">
                  <label htmlFor="org-slug-input">{tAuth('orgSlug.label')}</label>
                </dt>
                <dd>
                  {canManageOrg ? (
                    <form onSubmit={(e) => void saveSlug(e)} className="space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          id="org-slug-input"
                          data-testid="org-slug-input"
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={slugInput}
                          placeholder={tAuth('orgSlug.placeholder')}
                          onChange={(e) => {
                            setSlugInput(e.target.value);
                            setSlugError('');
                            setSlugSaved(false);
                          }}
                          aria-describedby={slugError ? 'org-slug-error' : 'org-slug-hint'}
                          aria-invalid={slugError ? true : undefined}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-lx-ink focus:border-lx-accent focus:outline-none dark:border-lx-line-strong dark:bg-lx-surface-subtle sm:max-w-sm"
                        />
                        <button
                          type="submit"
                          data-testid="org-slug-save"
                          disabled={slugBusy || slugInput.trim() === savedSlug}
                          className="inline-flex items-center justify-center rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-white hover:bg-lx-accent-hover disabled:opacity-40"
                        >
                          {slugBusy ? tAuth('orgSlug.saving') : tAuth('orgSlug.save')}
                        </button>
                      </div>
                      <p id="org-slug-hint" className="text-xs text-slate-500 dark:text-slate-400">
                        {tAuth('orgSlug.hint')}
                      </p>
                      {slugError && (
                        <p
                          id="org-slug-error"
                          data-testid="org-slug-error"
                          role="alert"
                          className="text-sm text-red-600 dark:text-red-300"
                        >
                          {slugError}
                        </p>
                      )}
                      {slugSaved && (
                        <p
                          data-testid="org-slug-saved"
                          role="status"
                          className="text-sm text-emerald-700 dark:text-emerald-300"
                        >
                          {tAuth('orgSlug.saved')}
                        </p>
                      )}
                    </form>
                  ) : (
                    <span
                      data-testid="org-slug-readonly"
                      className="break-all font-mono text-slate-700 dark:text-slate-200"
                    >
                      {savedSlug}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            <p className="mt-4">
              <Link
                href="/settings?section=api-keys"
                data-testid="org-api-keys-link"
                className="text-sm font-medium text-sky-700 dark:text-sky-300 hover:underline"
              >
                {tAuth('apiKeys.title')}
              </Link>
            </p>
          </section>
        )}
        {section === 'security' && <TotpPanel />}

        {section === 'api-keys' && <OrgApiKeys />}

        {section === 'members' && <MembersPanel />}

        {section === 'notifications' && (
          <>
            <NotificationPreferencesPanel />

            <NotificationTargetsPanel />
          </>
        )}

        {section === 'danger' && (
          <section className="rounded-xl border border-red-200 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/40 p-4 shadow-sm sm:p-6">
            <h2 className="mb-1 font-semibold text-red-800 dark:text-red-300">
              {t('settings.dangerTitle', { defaultValue: 'Danger zone' })}
            </h2>
            <p className="mb-4 text-sm text-red-900/80 dark:text-red-200/90">
              {t('settings.dangerBody', {
                defaultValue:
                  'Permanently delete this organization and all its projects. This cannot be undone.',
              })}
            </p>
            {!open ? (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="rounded-lg border border-red-300 dark:border-red-800/60 bg-white dark:bg-lx-surface px-4 py-2 text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
              >
                {t('settings.deleteOpen', { defaultValue: 'Delete organization' })}
              </button>
            ) : (
              <div className="space-y-3 rounded-lg border border-red-200 dark:border-red-800/60 bg-white dark:bg-lx-surface p-4">
                <label
                  htmlFor="confirm-delete-email"
                  className="block text-sm font-medium text-lx-ink"
                >
                  {t('settings.confirmEmailLabel', {
                    defaultValue: 'Type the organization name to confirm',
                  })}
                </label>
                <input
                  id="confirm-delete-email"
                  type="text"
                  autoComplete="off"
                  placeholder={props.orgName}
                  value={confirmEmail}
                  onChange={(e) => setConfirmEmail(e.target.value)}
                  aria-describedby={error ? 'delete-org-error' : undefined}
                  aria-invalid={error ? true : undefined}
                  className="w-full rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 font-mono text-sm"
                />
                {error && (
                  <p
                    id="delete-org-error"
                    role="alert"
                    className="text-sm text-red-600 dark:text-red-300"
                  >
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void deleteOrg()}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-40"
                  >
                    {busy ? 'Deleting…' : 'Delete organization'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setOpen(false);
                      setConfirmEmail('');
                      setError('');
                    }}
                    className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink-muted hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </SettingsLayout>
    </main>
  );
}
