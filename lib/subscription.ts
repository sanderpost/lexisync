import prisma from '@/lib/prisma';
import { PLANS, type PlanId } from '@/lib/plans';

export async function updateSubscription(
  orgId: string,
  data: {
    subscriptionStatus?: string | null;
    subscriptionId?: string | null;
    subscriptionPriceId?: string | null;
    stripeCustomerId?: string | null;
    plan?: PlanId;
  }
) {
  return prisma.organization.update({
    where: { id: orgId },
    data,
  });
}

export async function getSubscriptionStatus(orgId: string) {
  return prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      plan: true,
      subscriptionStatus: true,
      subscriptionPriceId: true,
      subscriptionId: true,
      stripeCustomerId: true,
    },
  });
}

export async function countOrgKeys(orgId: string) {
  return prisma.key.count({
    where: {
      namespace: {
        project: { organizationId: orgId },
      },
    },
  });
}

export async function assertWithinLimits(orgId: string, planId: PlanId) {
  const plan = PLANS[planId];
  const [projectCount, keyCount] = await Promise.all([
    prisma.project.count({ where: { organizationId: orgId } }),
    countOrgKeys(orgId),
  ]);
  return {
    ok: projectCount < plan.maxProjects && keyCount < plan.maxKeys,
    projectCount,
    keyCount,
    limits: plan,
  };
}