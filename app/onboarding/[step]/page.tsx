import { Suspense } from 'react';
import { OnboardingWizard } from '@/components/onboarding-wizard';

export default async function OnboardingPage({
  params,
}: {
  params: Promise<{ step: string }>;
}) {
  const { step: stepStr } = await params;
  const step = Math.min(5, Math.max(1, parseInt(stepStr, 10) || 1));

  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500">Loading…</div>}>
      <OnboardingWizard step={step} />
    </Suspense>
  );
}