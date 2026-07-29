'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { useTranslation } from 'react-i18next';
import { AuthNav } from '@/components/auth-nav';

type Provider = 'google' | 'github' | 'microsoft';

const PROVIDER_ICONS: Record<Provider, React.ReactNode> = {
  google: (
    <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.7 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.9 2.4 2.7 6.6 2.7 11.7S6.9 21 12 21c5.2 0 8.6-3.6 8.6-8.7 0-.6-.1-1-.2-1.5H12z"
      />
    </svg>
  ),
  github: (
    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden>
      <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 .1.7 1.6 2.8 1.1.1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2 0-.3-.5-1.5.1-3.1 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.1 2.8.1 3.1.8.8 1.2 1.9 1.2 3.2 0 4.7-2.9 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3z" />
    </svg>
  ),
  microsoft: (
    <svg className="w-5 h-5" viewBox="0 0 23 23" aria-hidden>
      <path fill="#f35325" d="M1 1h10v10H1z" />
      <path fill="#81bc06" d="M12 1h10v10H12z" />
      <path fill="#05a6f0" d="M1 12h10v10H1z" />
      <path fill="#ffba08" d="M12 12h10v10H12z" />
    </svg>
  ),
};

const PROVIDER_STYLE: Record<Provider, string> = {
  google: 'bg-white text-slate-900 border border-slate-200 hover:bg-slate-50',
  github: 'bg-slate-900 text-white hover:bg-slate-800',
  microsoft: 'bg-[#2F2F2F] text-white hover:bg-black',
};

function LoginInner() {
  const search = useSearchParams();
  const { t } = useTranslation('auth');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const [providersError, setProvidersError] = useState('');
  const [alreadyIn, setAlreadyIn] = useState(false);
  const errorCode = search.get('error') || '';
  const returnTo = search.get('returnTo') || '/dashboard';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setProvidersError('');
      try {
        const res = await fetch('/api/auth/providers', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const d = (await res.json().catch(() => ({}))) as {
          providers?: Provider[];
          loggedIn?: boolean;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          setProvidersError(d.error || `Providers unavailable (${res.status})`);
          setProviders([]);
          return;
        }
        if (d.loggedIn) {
          setAlreadyIn(true);
          // Soft redirect — still show Dashboard CTA if navigation is slow
          window.location.replace(returnTo.startsWith('/') ? returnTo : '/dashboard');
          return;
        }
        setProviders((d.providers || []) as Provider[]);
      } catch (e) {
        if (cancelled) return;
        setProvidersError(e instanceof Error ? e.message : 'Failed to load providers');
        setProviders([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [returnTo]);

  const errorMsg = errorCode
    ? t(`error.${errorCode}`) !== `error.${errorCode}`
      ? t(`error.${errorCode}`)
      : t('error.generic', { defaultValue: 'Login error: {{code}}', code: errorCode })
    : '';

  const labels: Record<Provider, string> = {
    google: t('continueGoogle', { defaultValue: 'Continue with Google' }),
    github: t('continueGithub', { defaultValue: 'Continue with GitHub' }),
    microsoft: t('continueMicrosoft', { defaultValue: 'Continue with Microsoft' }),
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <header className="px-6 py-6 max-w-lg mx-auto w-full flex items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-lg">
          <span className="w-8 h-8 rounded-lg bg-sky-500 flex items-center justify-center text-xs">
            LX
          </span>
          {t('brand', { defaultValue: 'LexiSync' })}
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSwitcher variant="dark" />
          <AuthNav variant="dark" showGetStarted={false} />
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-6 pb-16">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-xl">
          <h1 className="text-2xl font-bold mb-2">{t('title', { defaultValue: 'Sign in' })}</h1>
          <p className="text-slate-400 text-sm mb-8">
            {t('subtitle', {
              defaultValue:
                'Use your work account to manage projects, API keys, and published catalogs.',
            })}
          </p>

          {errorMsg && (
            <div className="mb-6 text-sm text-red-200 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <p className="text-slate-500 text-sm">
              {t('loadingProviders', { defaultValue: 'Loading providers…' })}
            </p>
          ) : alreadyIn ? (
            <div className="space-y-4">
              <p className="text-sm text-emerald-200/90">
                {t('alreadySignedIn', { defaultValue: 'You are already signed in.' })}
              </p>
              <Link
                href={returnTo.startsWith('/') ? returnTo : '/dashboard'}
                className="flex w-full items-center justify-center rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-400"
              >
                {t('continueDashboard', { defaultValue: 'Continue to dashboard' })}
              </Link>
            </div>
          ) : providers.length === 0 ? (
            <div className="space-y-3 text-sm text-amber-100/90 bg-amber-950/40 border border-amber-900/60 rounded-lg p-4">
              <p className="font-medium">
                {t('noProvidersTitle', { defaultValue: 'No social providers configured' })}
              </p>
              <p className="text-amber-200/80">
                {t('noProvidersBody', {
                  defaultValue:
                    'Set OAuth env vars on the server (GOOGLE_CLIENT_*, GITHUB_CLIENT_*, MICROSOFT_CLIENT_*) and redeploy. See docs.',
                })}
              </p>
              {providersError ? (
                <p className="text-xs text-red-300 font-mono break-all">{providersError}</p>
              ) : null}
              <button
                type="button"
                className="text-sky-400 underline"
                onClick={() => {
                  setLoading(true);
                  setProvidersError('');
                  void fetch('/api/auth/providers', { cache: 'no-store' })
                    .then(async (r) => {
                      const d = await r.json();
                      setProviders((d.providers || []) as Provider[]);
                      if (d.loggedIn) window.location.href = returnTo;
                    })
                    .catch((e) =>
                      setProvidersError(e instanceof Error ? e.message : 'Retry failed'),
                    )
                    .finally(() => setLoading(false));
                }}
              >
                Retry
              </button>
              <Link href="/docs" className="block text-sky-400 underline">
                {t('configGuide', { defaultValue: 'Configuration guide →' })}
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {providers.map((p) => {
                const href = `/api/auth/${p}?returnTo=${encodeURIComponent(returnTo)}`;
                return (
                  <a
                    key={p}
                    href={href}
                    className={`flex items-center justify-center gap-3 w-full px-4 py-3 rounded-xl text-sm font-semibold transition ${PROVIDER_STYLE[p]}`}
                  >
                    {PROVIDER_ICONS[p]}
                    {labels[p]}
                  </a>
                );
              })}
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500 leading-relaxed">
            {t('footerNote', {
              defaultValue:
                'By continuing you agree to use LexiSync for your organization. API access still uses sk_ / pub_ keys — social login is only for the dashboard.',
            })}
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
      <LoginInner />
    </Suspense>
  );
}
