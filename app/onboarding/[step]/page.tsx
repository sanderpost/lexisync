import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { OnboardingWizard } from '@/components/onboarding-wizard';
import { getSession } from '@/lib/session';

export default async function OnboardingPage({ params }: { params: Promise<{ step: string }> }) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    const { step } = await params;
    redirect(`/login?returnTo=/onboarding/${step || 1}`);
  }

  if (session.organizationId) {
    const { twoFactorGatePath } = await import('@/lib/two-factor-gate');
    const gate = await twoFactorGatePath(session.userId, session.organizationId);
    if (gate) redirect(gate);
  }

  const { step: stepStr } = await params;
  const step = Math.min(5, Math.max(1, parseInt(stepStr, 10) || 1));

  return (
    <Suspense
      fallback={<div className="p-12 text-center text-slate-600 dark:text-slate-300">Loading…</div>}
    >
      <OnboardingWizard step={step} />
    </Suspense>
  );
}
