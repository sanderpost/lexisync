'use client';

import { useState } from 'react';
import { DashboardShell } from '@/components/dashboard-shell';

export default function BillingClient({
  orgName,
  plan,
  status,
}: {
  orgName: string;
  plan: string;
  status: string | null;
}) {
  const [loading, setLoading] = useState(false);

  async function openPortal() {
    setLoading(true);
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else alert(data.error || 'Could not open portal');
    } finally {
      setLoading(false);
    }
  }

  return (
    <DashboardShell orgName={orgName} plan={plan}>
      <div className="p-8 max-w-xl">
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Billing</h1>
        <p className="text-slate-600 mb-8">
          Manage payment methods, invoices, and subscription changes in the Stripe Customer Portal.
        </p>
        <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6">
          <p className="text-sm text-slate-500">Current plan</p>
          <p className="text-2xl font-bold capitalize">{plan}</p>
          <p className="text-sm text-slate-500 mt-2">
            Subscription status: {status || 'none (free)'}
          </p>
        </div>
        <button
          onClick={openPortal}
          disabled={loading}
          className="bg-slate-900 text-white px-5 py-2.5 rounded-lg font-medium disabled:opacity-50"
        >
          {loading ? 'Opening…' : 'Open Stripe billing portal'}
        </button>
        <p className="text-xs text-slate-400 mt-4">
          Requires an active paid subscription and Stripe Customer Portal enabled in your Stripe Dashboard.
        </p>
      </div>
    </DashboardShell>
  );
}