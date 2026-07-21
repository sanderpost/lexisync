import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Check } from 'lucide-react';
import { PLANS } from '@/lib/plans';
import { isPricingEnabled } from '@/lib/features';
import { MarketingShell } from '@/components/marketing-shell';

export const metadata = {
  title: 'Pricing',
  description:
    'LexiSync Free and Pro plans — CDN downloads, source words, AI translate. Pro from €4.99/mo.',
  robots: { index: true, follow: true },
  alternates: { canonical: '/pricing' },
};

/** Re-evaluate FEATURE_PRICING on each request (avoid stale static HTML). */
export const dynamic = 'force-dynamic';

function formatPrice(n: number) {
  if (n === 0) return '€0';
  return new Intl.NumberFormat('en-EU', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
  }).format(n);
}

export default function PricingPage() {
  if (!isPricingEnabled()) {
    redirect('/');
  }

  const plans = [PLANS.free, PLANS.pro];

  return (
    <MarketingShell active="pricing" wide>
      <div className="max-w-3xl mb-12">
        <p className="text-sky-600 font-medium text-sm mb-3">Pricing</p>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-slate-900 mb-4">
          Simple pricing
        </h1>
        <p className="text-lg text-slate-600 leading-relaxed">
          Free forever for small catalogs. Pro unlocks 30k source words, 3M CDN downloads/mo, unlimited
          languages, and AI translate.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6 max-w-3xl">
        {plans.map((plan) => {
          const isPro = plan.id === 'pro';
          return (
            <div
              key={plan.id}
              className={`relative bg-white rounded-2xl border p-8 shadow-sm flex flex-col ${
                isPro ? 'border-sky-400 ring-2 ring-sky-100' : 'border-slate-200'
              }`}
            >
              {isPro && (
                <span className="absolute -top-3 left-6 bg-sky-600 text-white text-xs font-semibold px-2.5 py-1 rounded-full">
                  Recommended
                </span>
              )}
              <h2 className="text-xl font-bold text-slate-900">{plan.name}</h2>
              <p className="text-4xl font-bold mt-4 tracking-tight text-slate-900">
                {formatPrice(plan.priceMonthly)}
                <span className="text-sm font-normal text-slate-500">/mo</span>
              </p>
              <ul className="mt-6 space-y-3 text-sm text-slate-600 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2 items-start">
                    <Check className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                href={
                  isPro
                    ? '/login?returnTo=/dashboard/billing'
                    : '/login?returnTo=/onboarding/1'
                }
                className={`mt-8 block text-center py-2.5 rounded-lg font-medium transition-colors ${
                  isPro
                    ? 'bg-sky-600 text-white hover:bg-sky-500'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {isPro ? 'Upgrade to Pro' : 'Start free'}
              </Link>
            </div>
          );
        })}
      </div>

      <div className="mt-16 max-w-3xl p-6 rounded-2xl bg-sky-50 border border-sky-100">
        <p className="font-semibold text-slate-900 mb-2">Questions about limits?</p>
        <p className="text-slate-600 text-sm mb-4">
          See plans, CDN quotas, and API error codes in the docs. Billing is managed via Stripe after you
          upgrade.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/docs#plans"
            className="inline-flex bg-sky-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-sky-700"
          >
            Plans in docs
          </Link>
          <Link
            href="/dashboard/billing"
            className="inline-flex border border-slate-300 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white"
          >
            Billing dashboard
          </Link>
        </div>
      </div>
    </MarketingShell>
  );
}
