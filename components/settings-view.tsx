'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MembersPanel } from '@/components/members-panel';
import { NotificationPreferencesPanel } from '@/components/notification-preferences-panel';
import { TotpPanel } from '@/components/totp-panel';
import { NotificationTargetsPanel } from '@/components/notification-targets-panel';

export function SettingsView(props: { orgName: string; slug: string }) {
  const { t } = useTranslation('dashboard');
  const { t: tAuth } = useTranslation('auth');
  const router = useRouter();
  const [confirmEmail, setConfirmEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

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
      className="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8"
    >
      <h1 id="settings-title" className="mb-2 text-2xl font-bold text-lx-ink sm:text-3xl">
        {t('settings.title', { defaultValue: 'Settings' })}
      </h1>

      <section className="mb-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6">
        <h2 className="mb-4 font-semibold text-lx-ink">
          {t('settings.orgTitle', { defaultValue: 'Organization' })}
        </h2>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">
              {t('settings.name', { defaultValue: 'Name' })}
            </dt>
            <dd className="break-words font-medium">{props.orgName}</dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">
              {t('settings.slug', { defaultValue: 'Slug' })}
            </dt>
            <dd className="break-all font-mono text-slate-700 dark:text-slate-200">{props.slug}</dd>
          </div>
          <div></div>
        </dl>
        <p className="mt-4">
          <Link
            href="/settings/api-keys"
            data-testid="org-api-keys-link"
            className="text-sm font-medium text-sky-700 dark:text-sky-300 hover:underline"
          >
            {tAuth('apiKeys.title')}
          </Link>
        </p>
      </section>

      <TotpPanel />

      <MembersPanel />

      <NotificationPreferencesPanel />

      <NotificationTargetsPanel />

      <section className="rounded-xl border border-red-200 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/40 p-4 shadow-sm sm:p-6">
        <h2 className="mb-1 font-semibold text-red-800 dark:text-red-300">
          {t('settings.dangerTitle', { defaultValue: 'Danger zone' })}
        </h2>
        <p className="mb-4 text-sm text-red-900/80">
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
            <label htmlFor="confirm-delete-email" className="block text-sm font-medium text-lx-ink">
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
    </main>
  );
}
