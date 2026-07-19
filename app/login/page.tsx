'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';

type Provider = 'google' | 'github' | 'microsoft';

const ERRORS: Record<string, string> = {
  provider_not_configured: 'That login provider is not configured on this server yet.',
  invalid_state: 'Login session expired. Please try again.',
  missing_code: 'Provider did not return an authorization code.',
  oauth_failed: 'Login failed at the provider. Try again or use another method.',
  provider_mismatch: 'Provider mismatch. Start login again.',
  access_denied: 'You cancelled the login.',
  unknown_provider: 'Unknown login provider.',
};

const PROVIDER_META: Record<
  Provider,
  { label: string; bg: string; hover: string; icon: React.ReactNode }
> = {
  google: {
    label: 'Continue with Google',
    bg: 'bg-white text-slate-900 border border-slate-200',
    hover: 'hover:bg-slate-50',
    icon: (
      <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden>
        <path
          fill="#EA4335"
          d="M12 10.2v3.9h5.5c-.2 1.3-1.7 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.9 2.4 2.7 6.6 2.7 11.7S6.9 21 12 21c5.2 0 8.6-3.6 8.6-8.7 0-.6-.1-1-.2-1.5H12z"
        />
      </svg>
    ),
  },
  github: {
    label: 'Continue with GitHub',
    bg: 'bg-slate-900 text-white',
    hover: 'hover:bg-slate-800',
    icon: (
      <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden>
        <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 .1.7 1.6 2.8 1.1.1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2 0-.3-.5-1.5.1-3.1 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.1 2.8.1 3.1.8.8 1.2 1.9 1.2 3.2 0 4.7-2.9 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3z" />
      </svg>
    ),
  },
  microsoft: {
    label: 'Continue with Microsoft',
    bg: 'bg-[#2F2F2F] text-white',
    hover: 'hover:bg-black',
    icon: (
      <svg className="w-5 h-5" viewBox="0 0 23 23" aria-hidden>
        <path fill="#f35325" d="M1 1h10v10H1z" />
        <path fill="#81bc06" d="M12 1h10v10H12z" />
        <path fill="#05a6f0" d="M1 12h10v10H1z" />
        <path fill="#ffba08" d="M12 12h10v10H12z" />
      </svg>
    ),
  },
};

function LoginInner() {
  const search = useSearchParams();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const errorCode = search.get('error') || '';
  const returnTo = search.get('returnTo') || '/dashboard';

  useEffect(() => {
    fetch('/api/auth/providers')
      .then((r) => r.json())
      .then((d) => {
        if (d.loggedIn) {
          window.location.href = returnTo;
          return;
        }
        setProviders((d.providers || []) as Provider[]);
      })
      .finally(() => setLoading(false));
  }, [returnTo]);

  const errorMsg = errorCode ? ERRORS[errorCode] || `Login error: ${errorCode}` : '';

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <header className="px-6 py-6 max-w-lg mx-auto w-full">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-lg">
          <span className="w-8 h-8 rounded-lg bg-sky-500 flex items-center justify-center text-xs">
            LX
          </span>
          LexiSync
        </Link>
      </header>

      <main className="flex-1 flex items-start justify-center px-6 pb-16">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-xl">
          <h1 className="text-2xl font-bold mb-2">Sign in</h1>
          <p className="text-slate-400 text-sm mb-8">
            Use your work account to manage projects, API keys, and published catalogs.
          </p>

          {errorMsg && (
            <div className="mb-6 text-sm text-red-200 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <p className="text-slate-500 text-sm">Loading providers…</p>
          ) : providers.length === 0 ? (
            <div className="space-y-3 text-sm text-amber-100/90 bg-amber-950/40 border border-amber-900/60 rounded-lg p-4">
              <p className="font-medium">No social providers configured</p>
              <p className="text-amber-200/80">
                Set OAuth env vars on the server (
                <code className="text-xs">GOOGLE_CLIENT_*</code>,{' '}
                <code className="text-xs">GITHUB_CLIENT_*</code>,{' '}
                <code className="text-xs">MICROSOFT_CLIENT_*</code>) and redeploy. See docs.
              </p>
              <Link href="/docs" className="text-sky-400 underline">
                Configuration guide →
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {providers.map((p) => {
                const meta = PROVIDER_META[p];
                const href = `/api/auth/${p}?returnTo=${encodeURIComponent(returnTo)}`;
                return (
                  <a
                    key={p}
                    href={href}
                    className={`flex items-center justify-center gap-3 w-full px-4 py-3 rounded-xl text-sm font-semibold transition ${meta.bg} ${meta.hover}`}
                  >
                    {meta.icon}
                    {meta.label}
                  </a>
                );
              })}
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500 leading-relaxed">
            By continuing you agree to use LexiSync for your organization. API access still uses{' '}
            <code className="text-slate-400">sk_</code> / <code className="text-slate-400">pub_</code>{' '}
            keys — social login is only for the dashboard.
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
