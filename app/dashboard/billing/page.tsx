import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import BillingClient from './billing-client';

export default async function BillingPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/dashboard/billing');
  }
  if (!session.organizationId) redirect('/onboarding/1');

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
  });
  if (!org) redirect('/onboarding/1');

  return (
    <BillingClient orgName={org.name} plan={org.plan} status={org.subscriptionStatus} />
  );
}
