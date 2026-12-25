'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';

const ERROR_KEYS: Record<string, string> = {
  invalid_token: 'reset.invalidToken',
  password_invalid: 'reset.passwordInvalid',
};

function ResetInner() {
  const { t } = useTranslation('auth');
  const token = useSearchParams().get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  /** Copy key of the current error. */
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('reset.mismatch');
      return;
    }
    setBusy(true);
    setError('');
    const res = await fetch('/api/auth/password-reset/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return setDone(true);
    const data = res ? await res.json().catch(() => ({})) : {};
    setError(ERROR_KEYS[data.error] || 'reset.failed');
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-lx-canvas px-4 text-lx-ink">
      <div className="w-full max-w-sm rounded-2xl border border-lx-line bg-white p-6 shadow-xl dark:bg-lx-surface">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold text-lx-ink">{t('reset.title')}</h1>
          <LanguageSwitcher variant="light" />
        </div>
        {done ? (
          <p
            role="status"
            data-testid="reset-done"
            className="mt-3 text-sm text-emerald-700 dark:text-emerald-300"
          >
            {t('reset.done')}
          </p>
        ) : !token ? (
          <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-red-300">
            {t('reset.invalidToken')}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
            <label className="block text-sm">
              <span className="text-lx-ink-muted">{t('reset.newPassword')}</span>
              <input
                type="password"
                required
                minLength={8}
                data-testid="reset-password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="text-lx-ink-muted">{t('reset.confirmPassword')}</span>
              <input
                type="password"
                required
                minLength={8}
                data-testid="reset-confirm"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
            {error && (
              <p
                role="alert"
                data-testid="reset-error"
                className="text-sm text-rose-700 dark:text-red-300"
              >
                {t(error)}
              </p>
            )}
            <button
              type="submit"
              data-testid="reset-submit"
              disabled={busy}
              className="w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {busy ? t('working') : t('reset.submit')}
            </button>
          </form>
        )}
        <Link
          href="/login"
          className="mt-4 inline-block text-xs text-lx-accent-text hover:underline"
        >
          {t('reset.toLogin')}
        </Link>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
