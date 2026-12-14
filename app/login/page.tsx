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
  const [localAuth, setLocalAuth] = useState(false);
  const [resetByEmail, setResetByEmail] = useState(false);
  const [bootstrap, setBootstrap] = useState(false);
  const [publicSignup, setPublicSignup] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState('');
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
          localAuth?: boolean;
          passwordResetByEmail?: boolean;
          bootstrap?: boolean;
          publicSignup?: boolean;
        };
        if (cancelled) return;
        if (!res.ok) {
          setProvidersError(d.error || `Providers unavailable (${res.status})`);
          setProviders([]);
          return;
        }
        if (d.loggedIn) {
          setAlreadyIn(true);
          window.location.replace(returnTo.startsWith('/') ? returnTo : '/dashboard');
          return;
        }
        setProviders((d.providers || []) as Provider[]);
        setLocalAuth(Boolean(d.localAuth));
        setResetByEmail(Boolean(d.passwordResetByEmail));
        setBootstrap(Boolean(d.bootstrap));
        setPublicSignup(Boolean(d.publicSignup));
        if (d.bootstrap) setMode('register');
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

  async function submitLocal(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    setLocalBusy(true);
    try {
      const path =
        mode === 'register' || bootstrap ? '/api/auth/local/register' : '/api/auth/local/login';
      const res = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          ...(mode === 'register' || bootstrap ? { name } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof body.message === 'string'
            ? body.message
            : typeof body.error === 'string'
              ? body.error
              : `HTTP ${res.status}`,
        );
      }
      window.location.href = returnTo.startsWith('/') ? returnTo : '/dashboard';
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLocalBusy(false);
    }
  }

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
          <h1 className="text-2xl font-bold mb-2">
            {bootstrap
              ? t('bootstrapTitle', { defaultValue: 'Create platform admin' })
              : t('title', { defaultValue: 'Sign in' })}
          </h1>
          <p className="text-slate-400 text-sm mb-8">
            {bootstrap
              ? t('bootstrapSubtitle', {
                  defaultValue:
                    'No accounts yet. This first user becomes platform admin (self-host).',
                })
              : t('subtitle', {
                  defaultValue:
                    'Use your work account to manage projects, API keys, and published catalogs.',
                })}
          </p>

          {(errorMsg || localError) && (
            <div className="mb-6 text-sm text-red-200 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2">
              {localError || errorMsg}
            </div>
          )}

          {loading ? (
            <p className="text-slate-500 text-sm">
              {t('loadingProviders', { defaultValue: 'Loading providers…' })}
            </p>
          ) : alreadyIn ? (
            <p className="text-slate-400 text-sm">
              {t('alreadyIn', { defaultValue: 'Already signed in — redirecting…' })}
            </p>
          ) : providersError && !localAuth ? (
            <div className="space-y-3 text-sm">
              <p className="text-red-300">{providersError}</p>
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
                      setLocalAuth(Boolean(d.localAuth));
                      setResetByEmail(Boolean(d.passwordResetByEmail));
                      setBootstrap(Boolean(d.bootstrap));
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
            </div>
          ) : (
            <div className="space-y-6">
              {localAuth && (
                <form onSubmit={(e) => void submitLocal(e)} className="space-y-3">
                  {(mode === 'register' || bootstrap) && (
                    <label className="block text-sm">
                      <span className="text-slate-400">{t('name', { defaultValue: 'Name' })}</span>
                      <input
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoComplete="name"
                      />
                    </label>
                  )}
                  <label className="block text-sm">
                    <span className="text-slate-400">{t('email', { defaultValue: 'Email' })}</span>
                    <input
                      type="email"
                      required
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="username"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="text-slate-400">
                      {t('password', { defaultValue: 'Password' })}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={
                        mode === 'register' || bootstrap ? 'new-password' : 'current-password'
                      }
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={localBusy}
                    className="w-full rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
                  >
                    {localBusy
                      ? t('working', { defaultValue: 'Please wait…' })
                      : bootstrap
                        ? t('createAdmin', { defaultValue: 'Create admin account' })
                        : mode === 'register'
                          ? t('createAccount', { defaultValue: 'Create account' })
                          : t('signIn', { defaultValue: 'Sign in' })}
                  </button>
                  {!bootstrap && mode === 'login' && resetByEmail && (
                    <Link
                      href="/forgot-password"
                      data-testid="forgot-password-link"
                      className="block w-full text-center text-xs text-slate-400 hover:text-sky-400"
                    >
                      {t('forgotPassword', { defaultValue: 'Wachtwoord vergeten?' })}
                    </Link>
                  )}
                  {!bootstrap && publicSignup && (
                    <button
                      type="button"
                      className="w-full text-center text-xs text-slate-400 hover:text-sky-400"
                      onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
                    >
                      {mode === 'login'
                        ? t('needAccount', { defaultValue: 'Need an account? Register' })
                        : t('haveAccount', { defaultValue: 'Have an account? Sign in' })}
                    </button>
                  )}
                  {!bootstrap && !publicSignup && (
                    <p className="text-xs text-slate-500">
                      {t('adminCreatesAccounts', {
                        defaultValue:
                          'Accounts are created by a platform admin. Contact your operator if you need access.',
                      })}
                    </p>
                  )}
                </form>
              )}

              {localAuth && providers.length > 0 && (
                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-800" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-slate-900 px-2 text-slate-500">
                      {t('orOauth', { defaultValue: 'or continue with' })}
                    </span>
                  </div>
                </div>
              )}

              {providers.length > 0 && (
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

              {!localAuth && providers.length === 0 && (
                <p className="text-sm text-slate-400">
                  {t('noAuthConfigured', {
                    defaultValue:
                      'No auth providers configured. Set OAuth env vars or enable LOCAL_AUTH for self-host.',
                  })}
                </p>
              )}
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500 leading-relaxed">
            {t('footerNote', {
              defaultValue:
                'By continuing you agree to use LexiSync for your organization. API access still uses sk_ / pub_ keys — dashboard login is separate.',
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
