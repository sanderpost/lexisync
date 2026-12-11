import prisma from '@/lib/prisma';
import { writeAuditLog, type AuditAction } from '@/lib/audit-log';
import type { Prisma } from '@/generated/prisma/client';

export type DeleteAuditContext = {
  action: Extract<AuditAction, 'account.delete.self' | 'account.delete.admin'>;
  actorUserId?: string | null;
  actorEmail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
};

/**
 * GDPR-style hard delete of a user and sole-owned org data.
 * Writes an AuditLog row first so the event survives the user wipe.
 */
export async function hardDeleteUser(
  userId: string,
  audit?: DeleteAuditContext,
): Promise<{
  deletedUserId: string;
  deletedOrgIds: string[];
  targetEmail: string;
}> {
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  });
  if (!target) {
    throw new Error('User not found');
  }

  const memberships = await prisma.membership.findMany({
    where: { userId },
    select: {
      organizationId: true,
      organization: { select: { id: true, name: true, slug: true } },
    },
  });

  const deletedOrgIds: string[] = [];
  const deletedOrgs: { id: string; name: string; slug: string }[] = [];

  // Preview which orgs will go (sole member)
  for (const m of memberships) {
    const others = await prisma.membership.count({
      where: {
        organizationId: m.organizationId,
        userId: { not: userId },
      },
    });
    if (others === 0) {
      deletedOrgIds.push(m.organizationId);
      deletedOrgs.push({
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
      });
    }
  }

  // Audit BEFORE delete so we never lose the trail if delete fails mid-way
  if (audit) {
    await writeAuditLog({
      action: audit.action,
      actorUserId: audit.actorUserId,
      actorEmail: audit.actorEmail,
      targetUserId: target.id,
      targetEmail: target.email,
      targetName: target.name,
      ip: audit.ip,
      userAgent: audit.userAgent,
      meta: {
        deletedOrgIds,
        deletedOrgs,
        membershipCount: memberships.length,
      } satisfies Prisma.InputJsonValue,
    });
  }

  await prisma.$transaction(async (tx) => {
    for (const orgId of deletedOrgIds) {
      await tx.organization.delete({ where: { id: orgId } });
    }
    await tx.user.delete({ where: { id: userId } });
  });

  return {
    deletedUserId: userId,
    deletedOrgIds,
    targetEmail: target.email,
  };
}

export function emailsMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
