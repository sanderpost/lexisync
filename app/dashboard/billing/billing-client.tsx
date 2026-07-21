'use client';

import { useState } from 'react';
import Link from 'next/link';
import { DashboardShell } from '@/components/dashboard-shell';
import { PLANS } from '@/lib/plans';

export default function BillingClient({
  orgName,
  plan,
  status,
  userName,
  isPlatformAdmin = false,
}: {
  orgName: string;
  plan: string;
  status: string | null;
  userName?: string;
  isPlatformAdmin?: boolean;
}) {
  const [loading, setLoading] = useState<'portal' | 'pro' | null>(null);
  const [error, setError] = useState('');

  async function openPortal() {
    setLoading('portal');
    setError('');
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setError(data.error || 'Could not open portal');
    } finally {
      setLoading(null);
    }
  }

  async function upgradePro() {
    setLoading('pro');
    setError('');
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: 'pro' }),
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setError(data.error || 'Checkout unavailable');
    } finally {
      setLoading(null);
    }
  }

  const isPro = plan === 'pro';
  const pro = PLANS.pro;

  return (
    <DashboardShell orgName={orgName} plan={plan} userName={userName} isPlatformAdmin={isPlatformAdmin}>
      <div className="p-8 max-w-2xl">
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Billing</h1>
        <p className="text-slate-600 mb-8">
          Free vs Pro. Manage payment methods and invoices in Stripe when subscribed.
        </p>

        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

        <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
          <p className="text-sm text-slate-500">Current plan</p>
          <p className="text-2xl font-bold capitalize">{plan}</p>
          <p className="text-sm text-slate-500 mt-2">
            Subscription status: {status || 'none (free)'}
          </p>
        </div>

        {!isPro && (
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-6 mb-6">
            <h2 className="font-semibold text-slate-900 mb-1">Upgrade to Pro — €{pro.priceMonthly}/mo</h2>
            <ul className="text-sm text-slate-600 space-y-1 mb-4">
              {pro.features.map((f) => (
                <li key={f}>• {f}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => void upgradePro()}
              disabled={loading !== null}
              className="bg-sky-600 text-white px-5 py-2.5 rounded-lg font-medium disabled:opacity-50"
            >
              {loading === 'pro' ? 'Redirecting…' : 'Upgrade with Stripe'}
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void openPortal()}
            disabled={loading !== null || !isPro}
            className="bg-slate-900 text-white px-5 py-2.5 rounded-lg font-medium disabled:opacity-50"
          >
            {loading === 'portal' ? 'Opening…' : 'Open Stripe billing portal'}
          </button>
          <Link
            href="/pricing"
            className="px-5 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View pricing
          </Link>
        </div>
        {!isPro && (
          <p className="text-xs text-slate-400 mt-4">
            Billing portal unlocks after an active Pro subscription.
          </p>
        )}
      </div>
    </DashboardShell>
  );
}
