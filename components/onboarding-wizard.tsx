'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

// Step 3 (plan selection) was removed; /onboarding/3 redirects to step 4.
const STEPS = [
  { n: 1, title: 'Organization' },
  { n: 2, title: 'Overview' },
  { n: 4, title: 'Project' },
  { n: 5, title: 'API & CLI' },
];
export function OnboardingWizard({ step }: { step: number }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [orgName, setOrgName] = useState('');
  const [projectName, setProjectName] = useState('My App');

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

  // Legacy step 3 (plan picker) → project step
  useEffect(() => {
    if (step !== 3) return;
    (async () => {
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 4 }),
      });
      router.replace('/onboarding/4');
    })().catch(() => {});
  }, [step, router]);

  async function continueFromOverview() {
    setLoading(true);
    try {
      await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboardingStep: 4 }),
      });
      router.push('/onboarding/4');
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

  async function finish() {
    await fetch('/api/org', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onboardingComplete: true, onboardingStep: 5 }),
    });
    router.push('/');
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-lx-surface-subtle flex flex-col">
      <header className="bg-white dark:bg-lx-surface border-b border-lx-line px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <Link href="/" className="font-bold text-lx-ink">
            LexiSync
          </Link>
          <span className="text-sm text-slate-500 dark:text-slate-400">
            Step {step} of {STEPS.length}
          </span>
        </div>
        <div className="max-w-2xl mx-auto mt-4 flex gap-2">
          {STEPS.map((s) => (
            <div
              key={s.n}
              className={`h-1 flex-1 rounded-full ${s.n <= step ? 'bg-lx-accent' : 'bg-lx-line'}`}
            />
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-12">
        {error && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 rounded-lg text-sm border border-red-100 dark:border-red-800/60">
            {error}
          </div>
        )}

        {step === 1 && (
          <>
            <h1 className="text-3xl font-bold text-lx-ink mb-2">Name your organization</h1>
            <p className="text-lx-ink-muted mb-8">
              You are signed in. Name the workspace for your team (or keep the default from login).
            </p>
            <label
              htmlFor="onboarding-org-name"
              className="block text-sm font-medium text-lx-ink mb-2"
            >
              Organization name
            </label>
            <input
              id="onboarding-org-name"
              className="w-full border border-slate-300 dark:border-lx-line-strong rounded-lg px-4 py-3 mb-2"
              placeholder="Acme Inc."
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              aria-describedby={orgName.trim() ? undefined : 'onboarding-org-hint'}
              aria-invalid={!orgName.trim() ? true : undefined}
            />
            <p id="onboarding-org-hint" className="mb-6 text-xs text-lx-ink-muted">
              Enter a name to continue.
            </p>
            <button
              disabled={!orgName.trim() || loading}
              onClick={createOrg}
              aria-disabled={!orgName.trim() || loading}
              className="bg-lx-accent text-lx-accent-ink px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Continue'}
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="text-3xl font-bold text-lx-ink mb-2">How LexiSync works</h1>
            <ul className="space-y-4 text-lx-ink-muted mb-8 list-disc pl-5">
              <li>Store keys per project and namespace</li>
              <li>Sync JSON locale files via CLI or REST</li>
              <li>Fetch translations at runtime or build time</li>
            </ul>
            <button
              onClick={continueFromOverview}
              disabled={loading}
              className="bg-lx-accent text-lx-accent-ink px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Continuing…' : 'Create a project'}
            </button>
          </>
        )}

        {step === 3 && (
          <p className="text-slate-500 dark:text-slate-400 text-sm">
            Redirecting to project setup…
          </p>
        )}

        {step === 4 && (
          <>
            <h1 className="text-3xl font-bold text-lx-ink mb-2">Create your first project</h1>
            <label
              htmlFor="onboarding-project-name"
              className="block text-sm font-medium text-lx-ink mb-2"
            >
              Project name
            </label>
            <input
              id="onboarding-project-name"
              className="w-full border border-slate-300 dark:border-lx-line-strong rounded-lg px-4 py-3 mb-2"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              aria-describedby="onboarding-project-hint"
              aria-invalid={!projectName.trim() ? true : undefined}
            />
            <p id="onboarding-project-hint" className="mb-6 text-xs text-lx-ink-muted">
              This becomes your first project.
            </p>
            <button
              disabled={loading}
              onClick={createProject}
              className="bg-lx-accent text-lx-accent-ink px-6 py-3 rounded-lg font-medium disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Continue'}
            </button>
          </>
        )}

        {step === 5 && (
          <>
            <h1 className="text-3xl font-bold text-lx-ink mb-2">Connect the CLI</h1>
            <p className="text-lx-ink-muted mb-6">
              {`Authenticate the CLI with lexisync auth <url> after creating a project key.`}
            </p>
            <pre className="bg-slate-100 dark:bg-lx-surface-subtle p-4 rounded-lg text-sm mb-8 overflow-x-auto">{`npm install -g lexisync
# or: npx lexisync sync -p <projectId> -f ./locales/en.json -l en
lexisync sync -p <projectId> -f ./locales/en.json -l en`}</pre>
            <button
              onClick={finish}
              className="bg-lx-accent text-lx-accent-ink px-6 py-3 rounded-lg font-medium"
            >
              Open dashboard
            </button>
          </>
        )}
      </main>
    </div>
  );
}
