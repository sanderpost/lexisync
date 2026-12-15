/**
 * P2-08: an owner or admin resets another member's two-factor authentication.
 * The secret, the pending secret, the recovery codes and the audit row are
 * written in one transaction. Nothing secret is stored in the audit row.
 */
import prisma from '@/lib/prisma';
import { auditLogData } from '@/lib/audit-log';
import { can, principalFrom, type Role } from '@/lib/permissions';

export type TotpResetActor = {
  userId: string | null;
  email: string | null;
  role: Role;
  ip?: string | null;
  userAgent?: string | null;
};

export type TotpResetError = 'forbidden' | 'self' | 'not_found' | 'not_enabled';

export async function resetMemberTotp(opts: {
  organizationId: string;
  userId: string;
  actor: TotpResetActor;
}): Promise<{ ok: true } | { error: TotpResetError }> {
  if (!can(principalFrom(opts.actor.role), 'members.manage')) return { error: 'forbidden' };
  if (opts.actor.userId && opts.actor.userId === opts.userId) return { error: 'self' };
  const member = await prisma.membership.findUnique({
    where: {
      userId_organizationId: { userId: opts.userId, organizationId: opts.organizationId },
    },
    select: {
      user: { select: { email: true, name: true, totpEnabledAt: true, totpPendingEnc: true } },
    },
  });
  if (!member) return { error: 'not_found' };
  if (!member.user.totpEnabledAt && !member.user.totpPendingEnc) return { error: 'not_enabled' };
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: opts.userId },
      data: { totpSecretEnc: null, totpEnabledAt: null, totpPendingEnc: null },
    });
    await tx.totpRecoveryCode.deleteMany({ where: { userId: opts.userId } });
    await tx.auditLog.create({
      data: auditLogData({
        action: 'auth.totp.reset',
        actorUserId: opts.actor.userId,
        actorEmail: opts.actor.email,
        targetUserId: opts.userId,
        targetEmail: member.user.email,
        targetName: member.user.name,
        ip: opts.actor.ip,
        userAgent: opts.actor.userAgent,
        meta: { organizationId: opts.organizationId },
      }),
    });
  });
  return { ok: true };
}
