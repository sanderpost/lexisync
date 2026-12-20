'use client';

import { safeReturnTo } from '@/lib/safe-return-to';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { AuthNav } from '@/components/auth-nav';

function MagicLinkInner() {
  const search = useSearchParams();
  const { t, i18n } = useTranslation('auth');
  const token = search.get('token') || '';
  const returnTo = safeReturnTo(search.get('returnTo'));
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState('');

  async function completeSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setErrorCode('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/magic-link/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, returnTo }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        totpRequired?: boolean;
        returnTo?: string;
        error?: string;
      };
      if (!res.ok) {
        setErrorCode(
          typeof body.error === 'string'
            ? body.error
            : res.status === 429
              ? 'rate_limited'
              : 'magic_link_invalid',
        );
        return;
      }
      window.location.href = body.totpRequired
        ? '/login/two-factor'
        : safeReturnTo(body.returnTo || returnTo);
    } catch {
      setErrorCode('login_failed');
    } finally {
      setBusy(false);
    }
  }

  const errorText = errorCode
    ? i18n.exists(`error.${errorCode}`, { ns: 'auth' })
      ? t(`error.${errorCode}`)
      : t('error.generic', { code: errorCode })
    : '';

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <header className="px-6 py-6 max-w-lg mx-auto w-full flex items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-lg">
          <span className="w-8 h-8 rounded-lg bg-sky-700 flex items-center justify-center text-xs">
            LX
          </span>
          {t('brand')}
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSwitcher variant="dark" />
          <AuthNav variant="dark" showGetStarted={false} />
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-6 pb-16">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-xl space-y-6">
          <div>
            <h1 className="text-2xl font-bold mb-2">{t('magicLink.landingTitle')}</h1>
            <p className="text-slate-400 text-sm">{t('magicLink.landingSubtitle')}</p>
          </div>

          {!token ? (
            <div className="space-y-4">
              <div className="text-sm text-red-200 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2">
                {t('magicLink.missingToken')}
              </div>
              <Link
                href="/login"
                className="inline-block text-sm text-sky-400 underline hover:text-sky-300"
              >
                {t('magicLink.backToLogin')}
              </Link>
            </div>
          ) : (
            <form onSubmit={(e) => void completeSignIn(e)} className="space-y-4">
              {errorText && (
                <div className="text-sm text-red-200 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2">
                  {errorText}
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                data-testid="magic-link-continue"
                className="w-full rounded-xl bg-sky-700 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-600 disabled:opacity-50"
              >
                {busy ? t('magicLink.verifying') : t('magicLink.continueButton')}
              </button>
              <Link
                href="/login"
                className="block w-full text-center text-xs text-slate-400 hover:text-sky-400"
              >
                {t('magicLink.backToLogin')}
              </Link>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export default function MagicLinkPage() {
  return (
    <Suspense>
      <MagicLinkInner />
    </Suspense>
  );
}
