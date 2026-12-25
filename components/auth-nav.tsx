'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type AuthUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
};

type Variant = 'dark' | 'light';

/**
 * Marketing/login chrome: guest → Sign in + Get started; signed-in → Dashboard.
 * Industry-standard pattern (Vercel/Stripe-style “go to app”).
 */
export function AuthNav({
  variant = 'light',
  showGetStarted = true,
  className = '',
}: {
  variant?: Variant;
  /** When false, only Sign in / Dashboard (e.g. compact login header) */
  showGetStarted?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('auth');
  const [status, setStatus] = useState<'loading' | 'guest' | 'user'>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/providers', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const d = (await res.json().catch(() => ({}))) as {
          loggedIn?: boolean;
          user?: AuthUser | null;
        };
        if (cancelled) return;
        if (d.loggedIn && d.user?.id) {
          setUser(d.user);
          setStatus('user');
        } else {
          setStatus('guest');
        }
      } catch {
        if (!cancelled) setStatus('guest');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const muted =
    variant === 'dark'
      ? 'text-slate-300 hover:text-white'
      : 'text-slate-600 hover:text-lx-accent-text dark:text-slate-300 dark:hover:text-white';
  const primary =
    variant === 'dark'
      ? 'whitespace-nowrap rounded-lg bg-lx-accent px-3 py-1.5 font-medium text-lx-accent-ink hover:bg-lx-accent-hover sm:px-4 sm:py-2'
      : 'whitespace-nowrap rounded-lg bg-lx-accent px-3 py-1.5 font-medium text-lx-accent-ink hover:bg-lx-accent-hover';

  if (status === 'loading') {
    return (
      <div className={`flex items-center gap-2 sm:gap-3 ${className}`} aria-hidden>
        <span className="inline-block h-8 w-16 animate-pulse rounded-md bg-slate-200/40 dark:bg-slate-700/40" />
        {showGetStarted ? (
          <span className="inline-block h-8 w-24 animate-pulse rounded-lg bg-slate-200/40 dark:bg-slate-700/40" />
        ) : null}
      </div>
    );
  }

  if (status === 'user') {
    const label = user?.name?.split(' ')[0] || user?.email?.split('@')[0] || '';
    return (
      <div
        className={`flex max-w-full flex-wrap items-center justify-end gap-2 sm:gap-3 ${className}`}
      >
        {label ? (
          <span
            className={`hidden max-w-[10rem] truncate text-xs sm:inline ${
              variant === 'dark' ? 'text-slate-400' : 'text-slate-600 dark:text-slate-300'
            }`}
            title={user?.email || undefined}
          >
            {label}
          </span>
        ) : null}
        <Link href="/dashboard" className={primary}>
          {t('nav.dashboard')}
        </Link>
      </div>
    );
  }

  return (
    <div
      className={`flex max-w-full flex-wrap items-center justify-end gap-2 sm:gap-3 ${className}`}
    >
      <Link href="/login" className={muted}>
        {t('nav.signIn')}
      </Link>
      {showGetStarted ? (
        <Link href="/login?returnTo=/onboarding/1" className={primary}>
          {t('nav.getStarted')}
        </Link>
      ) : null}
    </div>
  );
}

/** Hero / main CTA that swaps to Dashboard when signed in */
export function AuthPrimaryCta({
  variant = 'dark',
  className = '',
  children,
}: {
  variant?: Variant;
  className?: string;
  /** Guest-only label (e.g. free start + arrow) */
  children: ReactNode;
}) {
  const { t } = useTranslation('auth');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/providers', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d: { loggedIn?: boolean }) => {
        if (!cancelled) setLoggedIn(Boolean(d.loggedIn));
      })
      .catch(() => {
        if (!cancelled) setLoggedIn(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const base =
    variant === 'dark'
      ? 'inline-flex items-center justify-center gap-2 rounded-xl bg-lx-accent px-5 py-3 font-semibold text-lx-accent-ink hover:bg-lx-accent-hover sm:px-6'
      : 'inline-flex items-center justify-center gap-2 rounded-xl bg-lx-accent px-5 py-3 font-semibold text-lx-accent-ink hover:bg-lx-accent-hover sm:px-6';

  if (loggedIn === null) {
    return (
      <span className={`${base} opacity-60 ${className}`} aria-hidden>
        …
      </span>
    );
  }

  if (loggedIn) {
    return (
      <Link href="/dashboard" className={`${base} ${className}`}>
        {t('nav.openDashboard')}
      </Link>
    );
  }

  return (
    <Link href="/login?returnTo=/onboarding/1" className={`${base} ${className}`}>
      {children}
    </Link>
  );
}
