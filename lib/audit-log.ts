import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

export type AuditAction =
  | 'auth.login.success'
  | 'auth.login.failure'
  | 'auth.magic_link.requested'
  | 'auth.magic_link.success'
  | 'auth.magic_link.failure'
  | 'admin.smtp.update'
  | 'admin.smtp.test'
  | 'account.delete.self'
  | 'account.delete.admin'
  | 'user.disable'
  | 'user.enable'
  | 'user.make_admin'
  | 'user.revoke_admin';

export type AuditLogInput = {
  action: AuditAction | string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  targetUserId?: string | null;
  targetEmail?: string | null;
  targetName?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Prisma.InputJsonValue;
};

/** Row written to AuditLog. Callers inside a transaction use this so a failure rolls the change back. */
export function auditLogData(opts: AuditLogInput): Prisma.AuditLogCreateInput {
  return {
    action: opts.action,
    actorUserId: opts.actorUserId || undefined,
    actorEmail: opts.actorEmail || undefined,
    targetUserId: opts.targetUserId || undefined,
    targetEmail: opts.targetEmail || undefined,
    targetName: opts.targetName || undefined,
    ip: opts.ip || undefined,
    userAgent: opts.userAgent?.slice(0, 500) || undefined,
    meta: opts.meta ?? undefined,
  };
}

export async function writeAuditLog(opts: AuditLogInput) {
  try {
    return await prisma.auditLog.create({ data: auditLogData(opts) });
  } catch (e) {
    console.error('[auditLog]', e);
    return null;
  }
}

/** Login / failed-login → same AuditLog table. */
export async function recordLoginEvent(opts: {
  userId?: string | null;
  email?: string | null;
  provider?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  success?: boolean;
}) {
  const ok = opts.success !== false;
  await writeAuditLog({
    action: ok ? 'auth.login.success' : 'auth.login.failure',
    actorUserId: opts.userId,
    actorEmail: opts.email,
    targetUserId: opts.userId,
    targetEmail: opts.email,
    ip: opts.ip,
    userAgent: opts.userAgent,
    meta: {
      provider: opts.provider ?? null,
      success: ok,
    },
  });
}
