import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  membership: { findUnique: vi.fn() },
  user: { update: vi.fn() },
  totpRecoveryCode: { deleteMany: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { resetMemberTotp } = await import('./totp-reset');

const actor = {
  userId: 'admin',
  email: 'a@b.nl',
  role: 'owner' as const,
  ip: '203.0.113.4',
  userAgent: 'test',
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(db));
  db.user.update.mockResolvedValue({});
  db.totpRecoveryCode.deleteMany.mockResolvedValue({ count: 10 });
  db.auditLog.create.mockResolvedValue({});
});

describe("reset another user's two-factor authentication (P2-08)", () => {
  it('clears the secret and the recovery codes and writes the audit row in one transaction', async () => {
    db.membership.findUnique.mockResolvedValue({
      user: { email: 'b@b.nl', name: 'B', totpEnabledAt: new Date(), totpPendingEnc: null },
    });
    expect(await resetMemberTotp({ organizationId: 'o1', userId: 'member', actor })).toEqual({
      ok: true,
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 'member' },
      data: { totpSecretEnc: null, totpEnabledAt: null, totpPendingEnc: null },
    });
    expect(db.totpRecoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userId: 'member' } });
    const audit = db.auditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe('auth.totp.reset');
    expect(audit.actorUserId).toBe('admin');
    expect(audit.targetUserId).toBe('member');
    expect(audit.targetEmail).toBe('b@b.nl');
    expect(audit.meta).toEqual({ organizationId: 'o1' });
    expect(JSON.stringify(audit)).not.toMatch(/secret|otpauth|[0-9]{6}/);

    db.membership.findUnique.mockResolvedValue({
      user: { email: 'b@b.nl', name: null, totpEnabledAt: null, totpPendingEnc: 'sealed' },
    });
    expect(await resetMemberTotp({ organizationId: 'o1', userId: 'member', actor })).toEqual({
      ok: true,
    });
  });

  it('refuses the wrong role, yourself, a non-member and someone without 2FA', async () => {
    expect(
      await resetMemberTotp({
        organizationId: 'o1',
        userId: 'member',
        actor: { ...actor, role: 'manager' },
      }),
    ).toEqual({ error: 'forbidden' });
    expect(await resetMemberTotp({ organizationId: 'o1', userId: 'admin', actor })).toEqual({
      error: 'self',
    });
    db.membership.findUnique.mockResolvedValue(null);
    expect(
      await resetMemberTotp({
        organizationId: 'o1',
        userId: 'member',
        actor: { ...actor, userId: null },
      }),
    ).toEqual({ error: 'not_found' });

    db.membership.findUnique.mockResolvedValue(null);
    expect(await resetMemberTotp({ organizationId: 'o1', userId: 'member', actor })).toEqual({
      error: 'not_found',
    });

    db.membership.findUnique.mockResolvedValue({
      user: { email: 'b@b.nl', name: 'B', totpEnabledAt: null, totpPendingEnc: null },
    });
    expect(await resetMemberTotp({ organizationId: 'o1', userId: 'member', actor })).toEqual({
      error: 'not_enabled',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('leaves two-factor authentication on when the audit row cannot be written', async () => {
    db.membership.findUnique.mockResolvedValue({
      user: { email: 'b@b.nl', name: 'B', totpEnabledAt: new Date(), totpPendingEnc: null },
    });
    db.auditLog.create.mockRejectedValue(new Error('audit down'));
    await expect(
      resetMemberTotp({ organizationId: 'o1', userId: 'member', actor }),
    ).rejects.toThrow('audit down');
  });
});
