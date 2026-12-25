'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';

type Preview = {
  organization: string;
  email: string;
  role: string;
  accountExists: boolean;
  localAuth: boolean;
};

function InviteInner() {
  const { t, i18n } = useTranslation('auth');
  const token = useSearchParams().get('token') || '';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [invalid, setInvalid] = useState(false);
  /** Email of the signed-in account, '' when nobody is signed in. */
  const [me, setMe] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return setInvalid(true);
    let cancelled = false;
    (async () => {
      const [p, who] = await Promise.all([
        fetch('/api/invitations/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        }).catch(() => null),
        fetch('/api/auth/me', { cache: 'no-store' }).catch(() => null),
      ]);
      if (cancelled) return;
      const user = who?.ok ? ((await who.json()) as { user?: { email?: string } }).user : null;
      setMe(user?.email?.toLowerCase() ?? '');
      if (!p?.ok) return setInvalid(true);
      setPreview((await p.json()) as Preview);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const errorText = (code: string) =>
    i18n.exists('invite.error.' + code, { ns: 'auth' })
      ? t('invite.error.' + code)
      : t('invite.error.generic');

  async function post(path: string, body: Record<string, string>) {
    setError('');
    setBusy(true);
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) {
      window.location.href = '/dashboard';
      return;
    }
    setBusy(false);
    const data = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
    setError(data.error || 'generic');
  }

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
    window.location.reload();
  }

  const loginHref = '/login?returnTo=' + encodeURIComponent('/invite?token=' + token);
  const link = 'mt-4 inline-block text-sm text-lx-accent-text hover:underline';
  const button =
    'w-full rounded-xl bg-lx-accent px-4 py-3 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-50';

  return (
    <main className="flex min-h-screen items-center justify-center bg-lx-canvas px-4 text-lx-ink">
      <div className="w-full max-w-sm rounded-2xl border border-lx-line bg-white p-6 shadow-xl dark:bg-lx-surface">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold text-lx-ink" data-testid="invite-title">
            {preview ? t('invite.title', { org: preview.organization }) : t('brand')}
          </h1>
          <LanguageSwitcher variant="light" />
        </div>

        {invalid ? (
          <p
            role="alert"
            data-testid="invite-invalid"
            className="mt-3 text-sm text-rose-700 dark:text-red-300"
          >
            {t('invite.invalid')}
          </p>
        ) : !preview || me === null ? (
          <p role="status" className="mt-3 text-sm text-lx-ink-muted">
            {t('invite.loading')}
          </p>
        ) : (
          <div className="mt-3 space-y-3 text-sm">
            <p>
              {t('invite.summary', {
                org: preview.organization,
                role: t('invite.role.' + preview.role),
              })}
            </p>
            <p className="text-lx-ink-muted">{t('invite.forEmail', { email: preview.email })}</p>

            {error && (
              <p
                role="alert"
                data-testid="invite-error"
                className="text-rose-700 dark:text-red-300"
              >
                {errorText(error)}
              </p>
            )}

            {me === preview.email ? (
              <>
                <p className="text-lx-ink-muted">{t('invite.signedInAs', { email: me })}</p>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="invite-accept"
                  onClick={() => void post('/api/invitations/accept', { token })}
                  className={button}
                >
                  {busy ? t('working') : t('invite.accept')}
                </button>
              </>
            ) : me ? (
              <>
                <p
                  role="alert"
                  data-testid="invite-mismatch"
                  className="text-amber-700 dark:text-amber-300"
                >
                  {t('invite.mismatch', { email: preview.email, other: me })}
                </p>
                <button type="button" onClick={() => void signOut()} className={button}>
                  {t('invite.signOut')}
                </button>
              </>
            ) : preview.accountExists || !preview.localAuth ? (
              <>
                <p className="text-lx-ink-muted">
                  {preview.accountExists
                    ? t('invite.accountExists')
                    : t('invite.noLocalAuth', { email: preview.email })}
                </p>
                <Link
                  href={loginHref}
                  data-testid="invite-signin"
                  className="block w-full rounded-xl bg-lx-accent px-4 py-3 text-center text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover"
                >
                  {t('invite.signInToAccept')}
                </Link>
              </>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void post('/api/invitations/register', { token, name, password });
                }}
              >
                <h2 className="font-semibold">{t('invite.createTitle')}</h2>
                <label className="block">
                  <span className="text-lx-ink-muted">{t('email')}</span>
                  <input
                    type="email"
                    readOnly
                    value={preview.email}
                    autoComplete="email"
                    className="mt-1 w-full rounded-lg border border-lx-line-strong bg-lx-surface-subtle px-3 py-2 text-sm text-lx-ink-muted"
                  />
                </label>
                <label className="block">
                  <span className="text-lx-ink-muted">{t('name')}</span>
                  <input
                    type="text"
                    value={name}
                    data-testid="invite-name"
                    autoComplete="name"
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                  />
                </label>
                <label className="block">
                  <span className="text-lx-ink-muted">{t('password')}</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    data-testid="invite-password"
                    autoComplete="new-password"
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-sm text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="invite-register"
                  className={button}
                >
                  {busy ? t('working') : t('invite.createSubmit')}
                </button>
                <Link href={loginHref} className={link}>
                  {t('invite.haveAccount')}
                </Link>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <InviteInner />
    </Suspense>
  );
}
