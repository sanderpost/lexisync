import prisma from '@/lib/prisma';
import { PLANS, type PlanId, utf8Bytes } from '@/lib/plans';

export async function countOrgKeys(orgId: string) {
  return prisma.key.count({
    where: {
      namespace: {
        project: { organizationId: orgId },
      },
    },
  });
}

/** Approximate catalog size = sum of translation value lengths (UTF-8). */
export async function sumOrgStorageBytes(orgId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ total: bigint | number | null }>>`
    SELECT COALESCE(SUM(octet_length(t.value)), 0) AS total
    FROM "Translation" t
    INNER JOIN "Key" k ON k.id = t."keyId"
    INNER JOIN "Namespace" n ON n.id = k."namespaceId"
    INNER JOIN "Project" p ON p.id = n."projectId"
    WHERE p."organizationId" = ${orgId}
  `;
  const v = rows[0]?.total ?? 0;
  return typeof v === 'bigint' ? Number(v) : Number(v);
}

export async function assertWithinLimits(orgId: string, planId: PlanId) {
  const plan = PLANS[planId] ?? PLANS.free;
  const [projectCount, keyCount, storageBytes] = await Promise.all([
    prisma.project.count({ where: { organizationId: orgId } }),
    countOrgKeys(orgId),
    sumOrgStorageBytes(orgId),
  ]);
  return {
    ok:
      projectCount < plan.maxProjects &&
      keyCount < plan.maxKeys &&
      storageBytes < plan.maxStorageBytes,
    projectCount,
    keyCount,
    storageBytes,
    limits: plan,
  };
}

export function assertValueSize(value: string, planId: PlanId): string | null {
  const plan = PLANS[planId] ?? PLANS.free;
  const n = utf8Bytes(value);
  if (n > plan.maxValueBytes) {
    return `Translation value too large (${n} bytes; max ${plan.maxValueBytes} on ${plan.name})`;
  }
  return null;
}

export function assertBatchValueSizes(
  values: string[],
  planId: PlanId
): string | null {
  for (const v of values) {
    const err = assertValueSize(v, planId);
    if (err) return err;
  }
  return null;
}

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
