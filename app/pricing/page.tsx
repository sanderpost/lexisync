import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PLANS } from '@/lib/plans';
import { isPricingEnabled } from '@/lib/features';

export default function PricingPage() {
  if (!isPricingEnabled()) {
    redirect('/');
  }

  const plans = [PLANS.free, PLANS.pro];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="max-w-5xl mx-auto px-6 py-8 flex justify-between items-center">
        <Link href="/" className="font-bold text-xl text-slate-900">
          LexiSync
        </Link>
        <Link href="/login?returnTo=/onboarding/1" className="text-sky-600 font-medium">
          Get started
        </Link>
      </header>
      <main className="max-w-5xl mx-auto px-6 pb-20">
        <h1 className="text-4xl font-bold text-slate-900 mb-4">Simple pricing</h1>
        <p className="text-slate-600 mb-12">
          Free forever for small catalogs. Pro unlocks 30k source words, 3M CDN downloads/mo, unlimited
          languages, and AI translate.
        </p>
        <div className="grid md:grid-cols-2 gap-6 max-w-3xl">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`bg-white rounded-2xl border p-8 shadow-sm ${
                plan.id === 'pro' ? 'border-sky-400 ring-2 ring-sky-100' : 'border-slate-200'
              }`}
            >
              <h2 className="text-xl font-bold">{plan.name}</h2>
              <p className="text-3xl font-bold mt-4">
                {plan.priceMonthly === 0 ? '€0' : `€${plan.priceMonthly}`}
                <span className="text-sm font-normal text-slate-500">/mo</span>
              </p>
              <ul className="mt-6 space-y-2 text-sm text-slate-600">
                {plan.features.map((f) => (
                  <li key={f}>• {f}</li>
                ))}
              </ul>
              <Link
                href={
                  plan.id === 'pro'
                    ? '/login?returnTo=/dashboard/billing'
                    : '/login?returnTo=/onboarding/1'
                }
                className={`mt-8 block text-center py-2.5 rounded-lg font-medium ${
                  plan.id === 'pro'
                    ? 'bg-sky-600 text-white hover:bg-sky-500'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {plan.id === 'pro' ? 'Upgrade to Pro' : 'Start free'}
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
