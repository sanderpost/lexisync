'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';

/** Second sign-in step (P2-08). The code is posted and never written to the console. */
export default function TwoFactorPage() {
  const { t, i18n } = useTranslation('auth');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const errorText = (value: string) =>
    i18n.exists('totp.error.' + value, { ns: 'auth' })
      ? t('totp.error.' + value)
      : t('totp.error.generic');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res = await fetch('/api/auth/totp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    setBusy(false);
    if (!res) {
      const fallback = 'generic';
      setError(fallback);
      return;
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; returnTo?: string };
    if (!res.ok) {
      setError(res.status === 429 ? 'rate_limited' : body.error || 'generic');
      return;
    }
    window.location.href = body.returnTo || '/dashboard';
  }

  return (
    <div className="flex min-h-screen flex-col bg-lx-canvas text-lx-ink">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 px-6 py-6">
        <Link href="/" className="inline-flex items-center gap-2 text-lg font-bold text-lx-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-lx-accent text-xs text-lx-accent-ink">
            LX
          </span>
          {t('brand')}
        </Link>
        <LanguageSwitcher variant="light" />
      </header>
      <main className="flex flex-1 items-start justify-center px-6 pb-16">
        <div
          data-testid="totp-challenge"
          className="w-full max-w-md rounded-2xl border border-lx-line bg-white p-8 shadow-xl dark:bg-lx-surface"
        >
          <h1 className="mb-2 text-2xl font-bold text-lx-ink">{t('totp.signInTitle')}</h1>
          <p className="mb-6 text-sm text-lx-ink-muted">{t('totp.signInIntro')}</p>
          <form onSubmit={(e) => void submit(e)} className="space-y-3">
            <label className="block text-sm" htmlFor="totp-challenge-code">
              <span className="text-lx-ink-muted">{t('totp.code')}</span>
              <input
                id="totp-challenge-code"
                data-testid="totp-challenge-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'totp-challenge-error' : undefined}
                className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
              />
            </label>
            {error && (
              <p
                id="totp-challenge-error"
                role="alert"
                className="text-sm text-rose-700 dark:text-red-300"
              >
                {errorText(error)}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {busy ? t('totp.working') : t('totp.signInSubmit')}
            </button>
          </form>
          <Link
            href="/login"
            className="mt-4 block w-full text-center text-xs text-lx-ink-muted hover:text-lx-accent-text"
          >
            {t('totp.signInBack')}
          </Link>
        </div>
      </main>
    </div>
  );
}
