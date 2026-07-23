'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { useAppT } from '@/components/i18n-provider';

export function SettingsView(props: {
  userName: string;
  email: string;
  providers: string;
  secretKey: string;
  publicKey: string;
  orgId: string;
  orgName: string;
  slug: string;
  plan: string;
}) {
  const t = useAppT();
  const router = useRouter();
  const [confirmEmail, setConfirmEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [secretKey, setSecretKey] = useState(props.secretKey);
  const [publicKey, setPublicKey] = useState(props.publicKey);
  const [keyMsg, setKeyMsg] = useState('');
  const [keyBusy, setKeyBusy] = useState<'secret' | 'public' | 'both' | null>(null);

  const emailOk =
    confirmEmail.trim().toLowerCase() === props.email.trim().toLowerCase();

  async function rotateKey(which: 'secret' | 'public' | 'both') {
    setKeyMsg('');
    setError('');
    const warn =
      which === 'secret'
        ? t('settings.rotateSecretConfirm')
        : which === 'public'
          ? t('settings.rotatePublicConfirm')
          : t('settings.rotateBothConfirm');
    if (!window.confirm(warn)) return;

    setKeyBusy(which);
    try {
      const res = await fetch('/api/org/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate', which }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        apiKey?: string;
        publicApiKey?: string;
        note?: string;
      };
      if (!res.ok) throw new Error(body.error || t('settings.rotateFailed'));
      if (body.apiKey) setSecretKey(body.apiKey);
      if (body.publicApiKey) setPublicKey(body.publicApiKey);
      setKeyMsg(body.note || t('settings.rotateOk'));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.rotateFailed'));
    } finally {
      setKeyBusy(null);
    }
  }

  async function deleteAccount() {
    setError('');
    if (!emailOk) {
      setError(t('settings.deleteEmailMismatch'));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmEmail }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || t('settings.deleteFailed'));
      }
      router.push('/?deleted=1');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('settings.deleteFailed'));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
      <h1 className="mb-2 text-2xl font-bold text-slate-900 sm:text-3xl">{t('settings.title')}</h1>
      <p className="mb-8 text-slate-500 sm:mb-10">{t('settings.subtitle')}</p>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-4 font-semibold text-slate-900">{t('settings.userTitle')}</h2>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-slate-500">{t('settings.name')}</dt>
            <dd className="break-words font-medium">{props.userName || '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.email')}</dt>
            <dd className="break-all font-medium">{props.email}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.providers')}</dt>
            <dd className="font-medium capitalize">{props.providers || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-1 font-semibold text-slate-900">{t('settings.keysTitle')}</h2>
        <p className="mb-4 text-sm text-slate-500">{t('settings.keysHint')}</p>
        <div className="space-y-4">
          <div>
            <CopyField label={t('settings.secretKey')} value={secretKey} mono />
            <button
              type="button"
              disabled={keyBusy !== null}
              onClick={() => void rotateKey('secret')}
              className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              {keyBusy === 'secret' ? t('settings.rotateBusy') : t('settings.rotateSecret')}
            </button>
          </div>
          <div>
            <CopyField label={t('settings.publicKey')} value={publicKey} mono />
            <button
              type="button"
              disabled={keyBusy !== null}
              onClick={() => void rotateKey('public')}
              className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              {keyBusy === 'public' ? t('settings.rotateBusy') : t('settings.rotatePublic')}
            </button>
          </div>
          <CopyField label={t('settings.orgId')} value={props.orgId} mono />
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={keyBusy !== null}
              onClick={() => void rotateKey('both')}
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-40"
            >
              {keyBusy === 'both' ? t('settings.rotateBusy') : t('settings.rotateBoth')}
            </button>
          </div>
          {keyMsg ? <p className="text-sm text-emerald-700">{keyMsg}</p> : null}
          {error && !open ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>
      </section>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-4 font-semibold text-slate-900">{t('settings.orgTitle')}</h2>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-slate-500">{t('settings.name')}</dt>
            <dd className="break-words font-medium">{props.orgName}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.slug')}</dt>
            <dd className="break-all font-mono text-slate-700">{props.slug}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.plan')}</dt>
            <dd className="font-medium capitalize">{props.plan}</dd>
          </div>
        </dl>
      </section>

      {/* Danger zone — GDPR account deletion */}
      <section className="rounded-xl border border-red-200 bg-red-50/40 p-4 shadow-sm sm:p-6">
        <h2 className="mb-1 font-semibold text-red-800">{t('settings.dangerTitle')}</h2>
        <p className="mb-4 text-sm text-red-900/80">{t('settings.dangerBody')}</p>

        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            {t('settings.deleteOpen')}
          </button>
        ) : (
          <div className="space-y-3 rounded-lg border border-red-200 bg-white p-4">
            <p className="text-sm text-slate-700">{t('settings.deleteConfirmHint')}</p>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-800">
                {t('settings.deleteTypeEmail')}
              </span>
              {/*
                GitHub-style: no autofill. autocomplete=off + random name +
                readOnly until focus blocks password managers.
              */}
              <input
                type="text"
                name={`lx-del-${Math.random().toString(36).slice(2)}`}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
                data-form-type="other"
                inputMode="email"
                placeholder={props.email}
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                readOnly
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-200"
              />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !emailOk}
                onClick={() => void deleteAccount()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? t('settings.deleteBusy') : t('settings.deleteSubmit')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  setConfirmEmail('');
                  setError('');
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                {t('settings.deleteCancel')}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
