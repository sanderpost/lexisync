import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { isPricingEnabled } from '@/lib/features';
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
  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);

  return (
    <BillingClient
      orgName={org.name}
      plan={org.plan}
      status={org.subscriptionStatus}
      userName={user?.name || user?.email || session.email}
      isPlatformAdmin={isPlatformAdmin}
    />
  );
}
