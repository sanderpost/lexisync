'use client';

import { safeReturnTo } from '@/lib/safe-return-to';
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
  google:
    'bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 dark:bg-lx-surface-subtle dark:text-slate-100 dark:border-lx-line-strong dark:hover:bg-lx-surface-hover',
  github:
    'bg-slate-900 text-white border border-slate-800 hover:bg-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:hover:bg-slate-700',
  microsoft:
    'bg-[#2F2F2F] text-white border border-slate-700/60 hover:bg-black dark:hover:bg-slate-800',
};

function LoginInner() {
  const search = useSearchParams();
  const { t, i18n } = useTranslation('auth');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  /** Untranslated failure, rendered through i18n so it follows the language. */
  const [providersError, setProvidersError] = useState<{ key: string; status?: number } | null>(
    null,
  );
  const [alreadyIn, setAlreadyIn] = useState(false);
  const [localAuth, setLocalAuth] = useState(false);
  const [resetByEmail, setResetByEmail] = useState(false);
  const [magicLinkEnabled, setMagicLinkEnabled] = useState(false);
  const [magicMode, setMagicMode] = useState(false);
  const [magicSentMsg, setMagicSentMsg] = useState('');
  const [bootstrap, setBootstrap] = useState(false);
  const [publicSignup, setPublicSignup] = useState(false);
  const [oidc, setOidc] = useState<{ displayName: string | null } | null>(null);
  const [oidcError, setOidcError] = useState('');
  const [breakGlass, setBreakGlass] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  /** Server error code (e.g. `invalid_credentials`) or a copy key; translated when rendered. */
  const [localError, setLocalError] = useState('');
  const errorCode = search.get('error') || '';
  const returnTo = safeReturnTo(search.get('returnTo'));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setProvidersError(null);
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
          magicLinkEnabled?: boolean;
          bootstrap?: boolean;
          publicSignup?: boolean;
          oidc?: { displayName: string | null } | null;
          oidcError?: string | null;
          breakGlass?: boolean;
        };
        if (cancelled) return;
        if (!res.ok) {
          setProvidersError({ key: 'providersUnavailable', status: res.status });
          setProviders([]);
          return;
        }
        if (d.loggedIn) {
          setAlreadyIn(true);
          window.location.replace(returnTo);
          return;
        }
        setProviders((d.providers || []) as Provider[]);
        setLocalAuth(Boolean(d.localAuth));
        setResetByEmail(Boolean(d.passwordResetByEmail));
        setMagicLinkEnabled(Boolean(d.magicLinkEnabled));
        setBootstrap(Boolean(d.bootstrap));
        setPublicSignup(Boolean(d.publicSignup));
        setOidc(d.oidc ?? null);
        setOidcError(d.oidcError || '');
        setBreakGlass(Boolean(d.breakGlass));
        if (d.bootstrap) setMode('register');
      } catch (e) {
        if (cancelled) return;
        setProvidersError({ key: 'providersFailed' });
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
          returnTo,
          ...(mode === 'register' || bootstrap ? { name } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : res.status === 429
              ? 'rate_limited'
              : 'loginFailed',
        );
      }
      window.location.href = body.totpRequired ? '/login/two-factor' : returnTo;
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'loginFailed');
    } finally {
      setLocalBusy(false);
    }
  }

  async function submitMagicLink(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    setMagicSentMsg('');
    setLocalBusy(true);
    try {
      const res = await fetch('/api/auth/magic-link/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, returnTo }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : res.status === 429
              ? 'rate_limited'
              : 'loginFailed',
        );
      }
      setMagicSentMsg(body.message || t('magicLink.sent'));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'loginFailed');
    } finally {
      setLocalBusy(false);
    }
  }

  const codeText = (code: string) =>
    i18n.exists(`error.${code}`, { ns: 'auth' })
      ? t(`error.${code}`)
      : t('error.generic', { code });
  const errorMsg = errorCode ? codeText(errorCode) : oidcError ? codeText(oidcError) : '';
  const localErrorMsg = localError ? codeText(localError) : '';

  const labels: Record<Provider, string> = {
    google: t('continueGoogle'),
    github: t('continueGithub'),
    microsoft: t('continueMicrosoft'),
  };

  return (
    <div className="min-h-screen bg-lx-canvas text-lx-ink flex flex-col">
      <header className="px-6 py-6 max-w-lg mx-auto w-full flex items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-lg text-lx-ink">
          <span className="w-8 h-8 rounded-lg bg-lx-accent flex items-center justify-center text-xs text-lx-accent-ink">
            LX
          </span>
          {t('brand')}
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSwitcher variant="light" />
          <AuthNav variant="light" showGetStarted={false} />
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-6 pb-16">
        <div className="w-full max-w-md bg-white dark:bg-lx-surface border border-lx-line rounded-2xl p-8 shadow-xl">
          <h1 className="text-2xl font-bold mb-2 text-lx-ink">
            {bootstrap ? t('bootstrapTitle') : t('title')}
          </h1>
          <p className="text-lx-ink-muted text-sm mb-8">
            {bootstrap ? t('bootstrapSubtitle') : t('subtitle')}
          </p>

          {(errorMsg || localError) && (
            <div className="mb-6 text-sm text-rose-700 bg-rose-50 border border-rose-200 dark:text-red-200 dark:bg-red-950/50 dark:border-red-900 rounded-lg px-3 py-2">
              {localErrorMsg || errorMsg}
            </div>
          )}

          {loading ? (
            <p className="text-lx-ink-muted text-sm">{t('loadingProviders')}</p>
          ) : alreadyIn ? (
            <p className="text-lx-ink-muted text-sm">{t('alreadyIn')}</p>
          ) : providersError && !localAuth ? (
            <div className="space-y-3 text-sm">
              <p className="text-rose-700 dark:text-red-300">
                {t(providersError.key, { status: providersError.status ?? '' })}
              </p>
              <button
                type="button"
                className="text-lx-accent-text underline"
                onClick={() => {
                  setLoading(true);
                  setProvidersError(null);
                  void fetch('/api/auth/providers', { cache: 'no-store' })
                    .then(async (r) => {
                      const d = await r.json();
                      setProviders((d.providers || []) as Provider[]);
                      setLocalAuth(Boolean(d.localAuth));
                      setResetByEmail(Boolean(d.passwordResetByEmail));
                      setMagicLinkEnabled(Boolean(d.magicLinkEnabled));
                      setBootstrap(Boolean(d.bootstrap));
                      setOidc(d.oidc ?? null);
                      setOidcError(d.oidcError || '');
                      setBreakGlass(Boolean(d.breakGlass));
                      if (d.loggedIn) window.location.href = returnTo;
                    })
                    .catch(() => setProvidersError({ key: 'retryFailed' }))
                    .finally(() => setLoading(false));
                }}
              >
                {t('retry')}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {breakGlass && !showPassword && (
                <button
                  type="button"
                  data-testid="break-glass-login"
                  className="w-full text-center text-sm text-lx-ink-muted underline hover:text-lx-ink"
                  onClick={() => setShowPassword(true)}
                >
                  {t('breakGlassSignIn')}
                </button>
              )}
              {breakGlass && showPassword && (
                <p className="text-xs text-lx-ink-muted">{t('breakGlassNote')}</p>
              )}

              {(localAuth || (breakGlass && showPassword)) &&
              magicMode &&
              !bootstrap &&
              !breakGlass ? (
                <form onSubmit={(e) => void submitMagicLink(e)} className="space-y-3">
                  <p className="text-xs text-lx-ink-muted">{t('magicLink.hint')}</p>
                  {magicSentMsg && (
                    <div
                      data-testid="magic-link-sent"
                      className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 dark:text-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-800 rounded-lg px-3 py-2"
                    >
                      {magicSentMsg}
                    </div>
                  )}
                  <label className="block text-sm">
                    <span className="text-lx-ink-muted">{t('email')}</span>
                    <input
                      type="email"
                      required
                      className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="username"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={localBusy}
                    data-testid="magic-link-submit"
                    className="w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                  >
                    {localBusy ? t('magicLink.sending') : t('magicLink.submit')}
                  </button>
                  <button
                    type="button"
                    className="w-full text-center text-xs text-lx-ink-muted hover:text-lx-accent-text"
                    onClick={() => {
                      setMagicMode(false);
                      setLocalError('');
                      setMagicSentMsg('');
                    }}
                  >
                    {t('magicLink.backToPassword')}
                  </button>
                </form>
              ) : (
                (localAuth || (breakGlass && showPassword)) && (
                  <form onSubmit={(e) => void submitLocal(e)} className="space-y-3">
                    {(mode === 'register' || bootstrap) && (
                      <label className="block text-sm">
                        <span className="text-lx-ink-muted">{t('name')}</span>
                        <input
                          className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoComplete="name"
                        />
                      </label>
                    )}
                    <label className="block text-sm">
                      <span className="text-lx-ink-muted">{t('email')}</span>
                      <input
                        type="email"
                        required
                        className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="username"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="text-lx-ink-muted">{t('password')}</span>
                      <input
                        type="password"
                        required
                        minLength={8}
                        className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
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
                      className="w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50"
                    >
                      {localBusy
                        ? t('working')
                        : bootstrap
                          ? t('createAdmin')
                          : mode === 'register'
                            ? t('createAccount')
                            : t('signIn')}
                    </button>
                    {!bootstrap && mode === 'login' && magicLinkEnabled && !breakGlass && (
                      <button
                        type="button"
                        data-testid="magic-link-toggle"
                        className="w-full rounded-xl border border-lx-line-strong bg-lx-surface-subtle px-4 py-2.5 text-sm font-medium text-lx-ink hover:bg-lx-surface-hover"
                        onClick={() => {
                          setMagicMode(true);
                          setLocalError('');
                          setMagicSentMsg('');
                        }}
                      >
                        {t('magicLink.toggle')}
                      </button>
                    )}
                    {!bootstrap && mode === 'login' && resetByEmail && !breakGlass && (
                      <Link
                        href="/forgot-password"
                        data-testid="forgot-password-link"
                        className="block w-full text-center text-xs text-lx-ink-muted hover:text-lx-accent-text"
                      >
                        {t('forgotPassword')}
                      </Link>
                    )}
                    {!bootstrap && publicSignup && (
                      <button
                        type="button"
                        className="w-full text-center text-xs text-lx-ink-muted hover:text-lx-accent-text"
                        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
                      >
                        {mode === 'login' ? t('needAccount') : t('haveAccount')}
                      </button>
                    )}
                    {!bootstrap && !publicSignup && (
                      <p className="text-xs text-lx-ink-muted">{t('adminCreatesAccounts')}</p>
                    )}
                  </form>
                )
              )}

              {(localAuth || (breakGlass && showPassword)) && (providers.length > 0 || oidc) && (
                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-lx-line" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white dark:bg-lx-surface px-2 text-lx-ink-muted">
                      {t('orOauth')}
                    </span>
                  </div>
                </div>
              )}

              {(oidc || providers.length > 0) && (
                <div className="space-y-3">
                  {oidc && (
                    <a
                      href={`/api/auth/oidc?returnTo=${encodeURIComponent(returnTo)}`}
                      data-testid="oidc-login"
                      className="flex items-center justify-center gap-3 w-full px-4 py-3 rounded-xl text-sm font-semibold transition bg-lx-accent text-lx-accent-ink hover:bg-lx-accent-hover"
                    >
                      {t('continueOidc', { name: oidc.displayName || t('oidcDefaultName') })}
                    </a>
                  )}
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

              {!localAuth && providers.length === 0 && !oidc && !breakGlass && (
                <p className="text-sm text-lx-ink-muted">{t('noAuthConfigured')}</p>
              )}
            </div>
          )}

          <p className="mt-8 text-xs text-lx-ink-muted leading-relaxed">{t('footerNote')}</p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-lx-canvas" />}>
      <LoginInner />
    </Suspense>
  );
}
