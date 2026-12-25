'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';

/** P1-06: "Wachtwoord vergeten" — asks for a reset link by email (only useful with SMTP). */
export default function ForgotPasswordPage() {
  const { t } = useTranslation('auth');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    setBusy(false);
    // The response is the same for every outcome; its text is shown from the auth copy.
    setDone(true);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-lx-canvas px-4 text-lx-ink">
      <div className="w-full max-w-sm rounded-2xl border border-lx-line bg-white p-6 shadow-xl dark:bg-lx-surface">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold text-lx-ink">{t('forgot.title')}</h1>
          <LanguageSwitcher variant="light" />
        </div>
        {done ? (
          <p role="status" data-testid="forgot-done" className="mt-3 text-sm text-lx-ink-muted">
            {t('forgot.sent')}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
            <p className="text-sm text-lx-ink-muted">{t('forgot.intro')}</p>
            <label className="block text-sm">
              <span className="text-lx-ink-muted">{t('email')}</span>
              <input
                type="email"
                required
                data-testid="forgot-email"
                autoComplete="username"
                className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button
              type="submit"
              data-testid="forgot-submit"
              disabled={busy}
              className="w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
            >
              {busy ? t('working') : t('forgot.submit')}
            </button>
          </form>
        )}
        <p className="mt-4 text-xs text-lx-ink-muted">{t('forgot.noEmail')}</p>
        <Link
          href="/login"
          className="mt-2 inline-block text-xs text-lx-accent-text hover:underline"
        >
          {t('forgot.back')}
        </Link>
      </div>
    </main>
  );
}
