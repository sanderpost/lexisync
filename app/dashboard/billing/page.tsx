import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { isPricingEnabled } from '@/lib/features';
import { effectivePlanId, BILLING_GRACE_DAYS } from '@/lib/billing';
import { resolveIsPlatformAdmin } from '@/lib/resolve-admin';
import BillingClient from './billing-client';

export default async function BillingPage() {
  if (!isPricingEnabled()) {
    redirect('/dashboard');
  }

  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/dashboard/billing');
  }
  if (!session.organizationId) redirect('/onboarding/1');

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
  });
  if (!org) redirect('/onboarding/1');

  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);
  const effective = effectivePlanId(org);

  return (
    <BillingClient
      orgName={org.name}
      plan={org.plan}
      effectivePlan={effective}
      status={org.subscriptionStatus}
      graceUntil={org.billingGraceUntil?.toISOString() ?? null}
      suspendedAt={org.billingSuspendedAt?.toISOString() ?? null}
      graceDays={BILLING_GRACE_DAYS}
      userName={user?.name || user?.email || session.email}
      isPlatformAdmin={isPlatformAdmin}
    />
  );
}
