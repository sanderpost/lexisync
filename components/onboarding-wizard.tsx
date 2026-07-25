'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PLANS, type PlanId } from '@/lib/plans';

const pricingEnabled =
  process.env.NEXT_PUBLIC_FEATURE_PRICING === 'true' ||
  process.env.NEXT_PUBLIC_FEATURE_PRICING === '1' ||
  process.env.NEXT_PUBLIC_FEATURE_PRICING === 'on';

const STEPS = pricingEnabled
  ? [
      { n: 1, title: 'Organization' },
      { n: 2, title: 'Overview' },
      { n: 3, title: 'Plan' },
      { n: 4, title: 'Project' },
      { n: 5, title: 'API & CLI' },
    ]
  : [
      { n: 1, title: 'Organization' },
      { n: 2, title: 'Overview' },
      { n: 4, title: 'Project' },
      { n: 5, title: 'API & CLI' },
    ];

export function OnboardingWizard({ step }: { step: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [orgName, setOrgName] = useState('');
  const [projectName, setProjectName] = useState('My App');
  const [keys, setKeys] = useState<{ apiKey?: string; publicApiKey?: string } | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('free');

  async function createOrg() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/organizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: orgName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 2, name: orgName }),
      });
      router.push('/onboarding/2');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  // OAuth already created a personal workspace — jump past naming if possible
  useEffect(() => {
    if (step !== 1) return;
    let cancelled = false;
    (async () => {
      const me = await fetch('/api/auth/me').then((r) => (r.ok ? r.json() : null));
      if (cancelled || !me?.organizationId) return;
      const org = me.organizations?.find((o: { id: string }) => o.id === me.organizationId);
      if (org && !org.onboardingComplete) {
        // Keep org name; advance to overview
        await fetch('/api/org', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ onboardingStep: 2 }),
        });
        router.replace('/onboarding/2');
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [step, router]);

  // Pricing off: never show plan picker — land on project step
  useEffect(() => {
    if (pricingEnabled || step !== 3) return;
    (async () => {
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 4, plan: 'free' }),
      });
      await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: 'free' }),
      }).catch(() => {});
      router.replace('/onboarding/4');
    })().catch(() => {});
  }, [step, router]);

  async function continueFromOverview() {
    if (!pricingEnabled) {
      setLoading(true);
      try {
        await fetch('/api/org', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ onboardingStep: 4, plan: 'free' }),
        });
        await fetch('/api/stripe/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: 'free' }),
        }).catch(() => {});
        router.push('/onboarding/4');
      } finally {
        setLoading(false);
      }
      return;
    }
    router.push('/onboarding/3');
  }

  async function selectPlan(planId: PlanId) {
    setSelectedPlan(planId);
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 4, plan: planId }),
      });
      router.push('/onboarding/4');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  async function createProject() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/org', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 5 }),
      });
      router.push('/onboarding/5');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (step === 5) {
      fetch('/api/org/keys')
        .then((r) => r.json())
        .then((data) => {
          if (data.apiKey) setKeys(data);
        });
    }
  }, [step]);

  async function finish() {
    await fetch('/api/org', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onboardingComplete: true, onboardingStep: 5 }),
    });
    router.push('/dashboard');
  }

  const checkoutSuccess = searchParams.get('checkout') === 'success';

  useEffect(() => {
    if (step === 4 && checkoutSuccess) {
      fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 4 }),
      }).catch(() => {});
    }
  }, [step, checkoutSuccess]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <Link href="/" className="font-bold text-slate-900">
            LexiSync
          </Link>
          <span className="text-sm text-slate-500">
            Step {step} of {STEPS.length}
          </span>
        </div>
        <div className="max-w-2xl mx-auto mt-4 flex gap-2">
          {STEPS.map((s) => (
            <div
              key={s.n}
              className={`h-1 flex-1 rounded-full ${s.n <= step ? 'bg-sky-500' : 'bg-slate-200'}`}
            />
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-12">
        {error && (
          <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-lg text-sm border border-red-100">
            {error}
          </div>
        )}

        {step === 1 && (
          <>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">Name your organization</h1>
            <p className="text-slate-600 mb-8">
              You are signed in. Name the workspace for your team (or keep the default from login).
            </p>
            <input
              className="w-full border border-slate-300 rounded-lg px-4 py-3 mb-6"
              placeholder="Acme Inc."
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
            />
            <button
              disabled={!orgName.trim() || loading}
              onClick={createOrg}
              className="bg-sky-600 text-white px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Continue'}
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">How LexiSync works</h1>
            <ul className="space-y-4 text-slate-600 mb-8 list-disc pl-5">
              <li>Store keys per project and namespace</li>
              <li>Sync JSON locale files via CLI or REST</li>
              <li>Fetch translations at runtime or build time</li>
            </ul>
            <button
              onClick={continueFromOverview}
              disabled={loading}
              className="bg-sky-600 text-white px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Continuing…' : pricingEnabled ? 'Choose a plan' : 'Create a project'}
            </button>
          </>
        )}

        {step === 3 && pricingEnabled && (
          <>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">Choose your plan</h1>
            <p className="text-slate-600 mb-8">
              You can change this anytime in the billing portal.
            </p>
            <div className="space-y-4">
              {(Object.keys(PLANS) as PlanId[]).map((id) => {
                const plan = PLANS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectPlan(id)}
                    disabled={loading}
                    className={`w-full text-left border rounded-xl p-5 hover:border-sky-400 transition ${
                      selectedPlan === id
                        ? 'border-sky-500 ring-2 ring-sky-100'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-lg">{plan.name}</span>
                      <span className="font-bold">
                        {plan.priceMonthly === 0 ? 'Free' : `€${plan.priceMonthly}/mo`}
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 mt-2">{plan.features.join(' · ')}</p>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 3 && !pricingEnabled && (
          <p className="text-slate-500 text-sm">Redirecting to project setup…</p>
        )}

        {step === 4 && (
          <>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">Create your first project</h1>
            {checkoutSuccess && (
              <p className="text-emerald-600 mb-4 text-sm font-medium">
                Payment successful — you&apos;re on a paid plan.
              </p>
            )}
            <input
              className="w-full border border-slate-300 rounded-lg px-4 py-3 mb-6"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
            />
            <button
              disabled={loading}
              onClick={createProject}
              className="bg-sky-600 text-white px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Continue'}
            </button>
          </>
        )}

        {step === 5 && (
          <>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">Connect the CLI</h1>
            <p className="text-slate-600 mb-6">
              Save these keys — the secret key is shown once here.
            </p>
            {keys && (
              <div className="space-y-4 mb-8 font-mono text-sm bg-slate-900 text-slate-100 p-5 rounded-xl">
                <div>
                  <p className="text-slate-400 text-xs mb-1">Secret API key</p>
                  <p className="break-all">{keys.apiKey}</p>
                </div>
                <div>
                  <p className="text-slate-400 text-xs mb-1">Public key</p>
                  <p className="break-all">{keys.publicApiKey}</p>
                </div>
              </div>
            )}
            <pre className="bg-slate-100 p-4 rounded-lg text-sm mb-8 overflow-x-auto">{`npm install -g lexisync
# or: npx lexisync sync -p <projectId> -f ./locales/en.json -l en
lexisync sync -p <projectId> -f ./locales/en.json -l en`}</pre>
            <button
              onClick={finish}
              className="bg-sky-600 text-white px-6 py-3 rounded-lg font-medium"
            >
              Open dashboard
            </button>
          </>
        )}
      </main>
    </div>
  );
}
