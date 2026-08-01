'use client';

import { useState } from 'react';
import Link from 'next/link';
import { DashboardShell } from '@/components/dashboard-shell';
import { PLANS } from '@/lib/plans';

export default function BillingClient({
  orgName,
  plan,
  effectivePlan,
  status,
  graceUntil,
  suspendedAt,
  graceDays,
  userName,
  isPlatformAdmin = false,
}: {
  orgName: string;
  plan: string;
  effectivePlan: string;
  status: string | null;
  graceUntil: string | null;
  suspendedAt: string | null;
  graceDays: number;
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

  const isPro = effectivePlan === 'pro';
  const pro = PLANS.pro;
  const pastDue = status === 'past_due';
  const suspended = !!suspendedAt || status === 'unpaid' || status === 'canceled';

  return (
    <DashboardShell
      orgName={orgName}
      plan={plan}
      userName={userName}
      isPlatformAdmin={isPlatformAdmin}
    >
      <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Billing</h1>
        <p className="text-slate-600 mb-8">
          Free vs Pro. Manage payment methods and invoices in Stripe when subscribed.
        </p>

        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

        {pastDue && !suspended && (
          <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-semibold">Payment failed</p>
            <p className="mt-1">
              Your card was declined or payment failed. Pro stays active until{' '}
              {graceUntil ? new Date(graceUntil).toLocaleString() : `${graceDays} days`} (grace
              period). Update your payment method in the Stripe portal to avoid downgrade to Free.
            </p>
            <button
              type="button"
              onClick={() => void openPortal()}
              className="mt-3 text-sm font-medium text-amber-900 underline"
            >
              Update payment method
            </button>
          </div>
        )}

        {suspended && (
          <div className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-950">
            <p className="font-semibold">Pro suspended</p>
            <p className="mt-1">
              Subscription is {status || 'inactive'}. Features run on Free limits (no AI translate,
              lower CDN quota). Resubscribe or fix payment to restore Pro.
            </p>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
          <p className="text-sm text-slate-500">Stored plan</p>
          <p className="text-2xl font-bold capitalize">{plan}</p>
          <p className="text-sm text-slate-500 mt-2">
            Effective entitlements:{' '}
            <strong className="text-slate-800 capitalize">{effectivePlan}</strong>
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Subscription status: {status || 'none (free)'}
          </p>
          {graceUntil && pastDue && (
            <p className="text-xs text-amber-700 mt-2">
              Grace until {new Date(graceUntil).toLocaleString()}
            </p>
          )}
        </div>

        {!isPro && (
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-6 mb-6">
            <h2 className="font-semibold text-slate-900 mb-1">
              Upgrade to Pro — €{pro.priceMonthly}/mo
            </h2>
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
            disabled={loading !== null || (!isPro && !pastDue && status !== 'active')}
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
      </div>
    </DashboardShell>
  );
}
