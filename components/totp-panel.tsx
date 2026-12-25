'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Setup = { secret: string; qrSvg: string; otpauth: string };

/**
 * Settings control for TOTP (P2-08). The secret and the recovery codes are shown
 * once, from the API response, and are not written to the console.
 */
export function TotpPanel() {
  const { t, i18n } = useTranslation('auth');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [requireTwoFactor, setRequireTwoFactor] = useState(false);
  const [canManage, setCanManage] = useState(false);

  const load = useCallback(async () => {
    const [account, org] = await Promise.all([
      fetch('/api/account/totp', { cache: 'no-store' }).catch(() => null),
      fetch('/api/org/security', { cache: 'no-store' }).catch(() => null),
    ]);
    if (!account?.ok) {
      setLoadFailed(true);
      setLoading(false);
      return;
    }
    const body = (await account.json()) as { enabled?: boolean };
    setEnabled(Boolean(body.enabled));
    if (org?.ok) {
      const policy = (await org.json()) as { requireTwoFactor?: boolean; canManage?: boolean };
      setRequireTwoFactor(Boolean(policy.requireTwoFactor));
      setCanManage(Boolean(policy.canManage));
    }
    setLoadFailed(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const errorText = (value: string) =>
    i18n.exists('totp.error.' + value, { ns: 'auth' })
      ? t('totp.error.' + value)
      : t('totp.error.generic');

  async function post(action: 'setup' | 'confirm' | 'disable', verification?: string) {
    setError('');
    setBusy(true);
    const res = await fetch('/api/account/totp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...(verification ? { code: verification } : {}) }),
    }).catch(() => null);
    setBusy(false);
    if (!res) {
      const fallback = 'generic';
      setError(fallback);
      return null;
    }
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      ok?: boolean;
      secret?: string;
      qrSvg?: string;
      otpauth?: string;
      recoveryCodes?: string[];
    };
    if (!res.ok) {
      setError(res.status === 429 ? 'rate_limited' : body.error || 'generic');
      return null;
    }
    return body;
  }

  async function toggleRequired(next: boolean) {
    setError('');
    setBusy(true);
    const previous = requireTwoFactor;
    setRequireTwoFactor(next);
    const res = await fetch('/api/org/security', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requireTwoFactor: next }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setRequireTwoFactor(previous);
      const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(res?.status === 403 ? 'forbidden' : body?.error || 'generic');
    }
  }

  async function start() {
    const body = await post('setup');
    if (body?.secret && body.qrSvg && body.otpauth) {
      setSetup({ secret: body.secret, qrSvg: body.qrSvg, otpauth: body.otpauth });
      setCode('');
      setCodes(null);
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const body = await post('confirm', code);
    if (body?.recoveryCodes) {
      setCodes(body.recoveryCodes);
      setSetup(null);
      setEnabled(true);
      setCode('');
    }
  }

  async function disable(e: React.FormEvent) {
    e.preventDefault();
    const body = await post('disable', code);
    if (body?.ok) {
      setEnabled(false);
      setCodes(null);
      setSetup(null);
      setCode('');
    }
  }

  return (
    <section
      id="two-factor"
      aria-labelledby="totp-title"
      data-testid="totp-panel"
      className="mb-6 rounded-xl border border-lx-line bg-white dark:bg-lx-surface p-4 shadow-sm sm:p-6"
    >
      <h2 id="totp-title" className="mb-1 font-semibold text-lx-ink">
        {t('totp.title')}
      </h2>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{t('totp.intro')}</p>
      {!loading && !loadFailed && requireTwoFactor && !enabled && !setup && !codes && (
        <p
          role="status"
          data-testid="totp-required"
          className="mb-4 rounded-lg border border-amber-300 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-950"
        >
          {t('totp.requiredBanner')}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('totp.loading')}</p>
      ) : loadFailed ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {t('totp.loadFailed')}
        </p>
      ) : codes ? (
        <div data-testid="totp-recovery">
          <h3 className="mb-1 text-sm font-semibold text-lx-ink">{t('totp.recoveryTitle')}</h3>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
            {t('totp.recoveryBody')}
          </p>
          <ol className="mb-4 grid gap-1 font-mono text-sm text-lx-ink sm:grid-cols-2">
            {codes.map((item) => (
              <li key={item} data-testid="totp-recovery-code">
                {item}
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => setCodes(null)}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover"
          >
            {t('totp.recoveryDone')}
          </button>
        </div>
      ) : setup ? (
        <form onSubmit={(e) => void confirm(e)} className="space-y-3">
          <img
            alt={t('totp.qrAlt')}
            width={180}
            height={180}
            data-testid="totp-qr"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrSvg)}`}
            className="rounded-md border border-lx-line bg-white dark:bg-lx-surface"
          />
          <p id="totp-manual" className="text-sm font-medium text-lx-ink">
            {t('totp.manual')}
          </p>
          <p
            aria-labelledby="totp-manual"
            data-testid="totp-secret"
            className="break-all font-mono text-sm text-lx-ink"
          >
            {setup.secret}
          </p>
          <label htmlFor="totp-code" className="block text-sm font-medium text-lx-ink">
            {t('totp.code')}
          </label>
          <input
            id="totp-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'totp-error' : undefined}
            className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
          />
          {error && (
            <p id="totp-error" role="alert" className="text-sm text-red-700 dark:text-red-300">
              {errorText(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-40"
            >
              {busy ? t('totp.working') : t('totp.confirm')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSetup(null);
                setError('');
                setCode('');
              }}
              className="rounded-lg border border-lx-line px-4 py-2 text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
            >
              {t('totp.cancel')}
            </button>
          </div>
        </form>
      ) : enabled ? (
        <form onSubmit={(e) => void disable(e)} className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('totp.on')}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('totp.disableHelp')}</p>
          <label htmlFor="totp-disable-code" className="block text-sm font-medium text-lx-ink">
            {t('totp.code')}
          </label>
          <input
            id="totp-disable-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'totp-disable-error' : undefined}
            className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-lx-line-strong px-3 py-2 text-sm"
          />
          {error && (
            <p
              id="totp-disable-error"
              role="alert"
              className="text-sm text-red-700 dark:text-red-300"
            >
              {errorText(error)}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg border border-red-300 dark:border-red-800/60 bg-white dark:bg-lx-surface px-4 py-2 text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-40"
          >
            {busy ? t('totp.working') : t('totp.disable')}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('totp.off')}</p>
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {errorText(error)}
            </p>
          )}
          <button
            type="button"
            data-testid="totp-start"
            disabled={busy}
            onClick={() => void start()}
            className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink hover:bg-lx-accent-hover disabled:opacity-40"
          >
            {busy ? t('totp.working') : t('totp.start')}
          </button>
        </div>
      )}

      {!loading && !loadFailed && canManage && (
        <label className="mt-6 flex items-start gap-2 border-t border-lx-line pt-4 text-sm text-lx-ink">
          <input
            type="checkbox"
            className="mt-1"
            data-testid="totp-org-required"
            checked={requireTwoFactor}
            disabled={busy}
            onChange={(e) => void toggleRequired(e.target.checked)}
          />
          <span>
            <span className="font-medium">{t('totp.orgLabel')}</span>
            <span className="mt-1 block text-slate-600 dark:text-slate-300">
              {t('totp.orgHelp')}
            </span>
          </span>
        </label>
      )}
    </section>
  );
}
