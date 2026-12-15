/**
 * P2-08: the organization switch that requires two-factor authentication.
 * The audit row is written in the same transaction as the change.
 */
import prisma from '@/lib/prisma';
import { auditLogData } from '@/lib/audit-log';
import { can, principalFrom, type Role } from '@/lib/permissions';

export type OrgSecurityActor = {
  userId: string | null;
  email: string | null;
  role: Role;
  ip?: string | null;
  userAgent?: string | null;
};

export async function setRequireTwoFactor(opts: {
  organizationId: string;
  requireTwoFactor: boolean;
  actor: OrgSecurityActor;
}): Promise<{ ok: true } | { error: 'forbidden' }> {
  if (!can(principalFrom(opts.actor.role), 'org.manage')) return { error: 'forbidden' };
  await prisma.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: opts.organizationId },
      data: { requireTwoFactor: opts.requireTwoFactor },
    });
    await tx.auditLog.create({
      data: auditLogData({
        action: 'org.two_factor.required',
        actorUserId: opts.actor.userId,
        actorEmail: opts.actor.email,
        ip: opts.actor.ip,
        userAgent: opts.actor.userAgent,
        meta: {
          organizationId: opts.organizationId,
          requireTwoFactor: opts.requireTwoFactor,
        },
      }),
    });
  });
  return { ok: true };
}
