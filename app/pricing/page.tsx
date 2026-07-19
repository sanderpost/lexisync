import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PLANS } from '@/lib/plans';
import { isPricingEnabled } from '@/lib/features';

export default function PricingPage() {
  if (!isPricingEnabled()) {
    redirect('/');
  }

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
        <p className="text-slate-600 mb-12">Start free. Upgrade when your key count grows.</p>
        <div className="grid md:grid-cols-3 gap-6">
          {Object.values(PLANS).map((plan) => (
            <div key={plan.id} className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm">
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
                href="/login?returnTo=/onboarding/1"
                className="mt-8 block text-center bg-slate-900 text-white py-2.5 rounded-lg font-medium hover:bg-slate-800"
              >
                Choose {plan.name}
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
