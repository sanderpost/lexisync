'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';

const ERRORS: Record<string, string> = {
  invalid_token: 'Deze resetlink is ongeldig, verlopen of al gebruikt. Vraag een nieuwe link aan.',
  password_invalid: 'Kies een wachtwoord van 8 tot 200 tekens.',
};

function ResetInner() {
  const token = useSearchParams().get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('De wachtwoorden zijn niet gelijk.');
      return;
    }
    setBusy(true);
    setError('');
    const res = await fetch('/api/auth/password-reset/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return setDone(true);
    const data = res ? await res.json().catch(() => ({})) : {};
    setError(ERRORS[data.error] || 'Opslaan is mislukt. Probeer het opnieuw.');
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <h1 className="text-lg font-semibold">Nieuw wachtwoord instellen</h1>
        {done ? (
          <p role="status" data-testid="reset-done" className="mt-3 text-sm text-emerald-300">
            Je wachtwoord is gewijzigd. Je bent overal uitgelogd; log opnieuw in met je nieuwe
            wachtwoord.
          </p>
        ) : !token ? (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {ERRORS.invalid_token}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
            <label className="block text-sm">
              <span className="text-slate-400">Nieuw wachtwoord</span>
              <input
                type="password"
                required
                minLength={8}
                data-testid="reset-password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="text-slate-400">Herhaal nieuw wachtwoord</span>
              <input
                type="password"
                required
                minLength={8}
                data-testid="reset-confirm"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" data-testid="reset-error" className="text-sm text-red-300">
                {error}
              </p>
            )}
            <button
              type="submit"
              data-testid="reset-submit"
              disabled={busy}
              className="w-full rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
            >
              {busy ? 'Even geduld…' : 'Wachtwoord opslaan'}
            </button>
          </form>
        )}
        <Link href="/login" className="mt-4 inline-block text-xs text-sky-400 hover:underline">
          Naar inloggen
        </Link>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
