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
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold">{t('forgot.title')}</h1>
          <LanguageSwitcher variant="dark" />
        </div>
        {done ? (
          <p role="status" data-testid="forgot-done" className="mt-3 text-sm text-slate-300">
            {t('forgot.sent')}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
            <p className="text-sm text-slate-400">{t('forgot.intro')}</p>
            <label className="block text-sm">
              <span className="text-slate-400">{t('email')}</span>
              <input
                type="email"
                required
                data-testid="forgot-email"
                autoComplete="username"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button
              type="submit"
              data-testid="forgot-submit"
              disabled={busy}
              className="w-full rounded-xl bg-sky-700 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-600 disabled:opacity-50"
            >
              {busy ? t('working') : t('forgot.submit')}
            </button>
          </form>
        )}
        <p className="mt-4 text-xs text-slate-400">{t('forgot.noEmail')}</p>
        <Link href="/login" className="mt-2 inline-block text-xs text-sky-400 hover:underline">
          {t('forgot.back')}
        </Link>
      </div>
    </main>
  );
}
