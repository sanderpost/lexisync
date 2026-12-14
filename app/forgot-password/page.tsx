'use client';

import Link from 'next/link';
import { useState } from 'react';

/** P1-06: "Wachtwoord vergeten" — asks for a reset link by email (only useful with SMTP). */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    setDone(
      data.message || 'Als dit e-mailadres bij een account hoort, is er een resetlink verstuurd.',
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <h1 className="text-lg font-semibold">Wachtwoord vergeten</h1>
        {done ? (
          <p role="status" data-testid="forgot-done" className="mt-3 text-sm text-slate-300">
            {done}
          </p>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
            <p className="text-sm text-slate-400">
              Vul je e-mailadres in. Als het bij een account hoort, sturen we een link om een nieuw
              wachtwoord te kiezen.
            </p>
            <label className="block text-sm">
              <span className="text-slate-400">E-mail</span>
              <input
                type="email"
                required
                data-testid="forgot-email"
                autoComplete="username"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button
              type="submit"
              data-testid="forgot-submit"
              disabled={busy}
              className="w-full rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
            >
              {busy ? 'Even geduld…' : 'Stuur resetlink'}
            </button>
          </form>
        )}
        <p className="mt-4 text-xs text-slate-500">
          Geen e-mail ontvangen? Vraag je beheerder om een resetlink.
        </p>
        <Link href="/login" className="mt-2 inline-block text-xs text-sky-400 hover:underline">
          Terug naar inloggen
        </Link>
      </div>
    </main>
  );
}
