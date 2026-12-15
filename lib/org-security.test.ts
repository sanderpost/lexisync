import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  organization: { update: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { setRequireTwoFactor } = await import('./org-security');

const actor = {
  userId: 'u1',
  email: 'a@b.nl',
  role: 'admin' as const,
  ip: '203.0.113.4',
  userAgent: 'test',
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(db));
  db.organization.update.mockResolvedValue({});
  db.auditLog.create.mockResolvedValue({});
});

describe('organization two-factor requirement (P2-08)', () => {
  it('writes the setting and the audit row in one transaction', async () => {
    const result = await setRequireTwoFactor({
      organizationId: 'o1',
      requireTwoFactor: true,
      actor,
    });
    expect(result).toEqual({ ok: true });
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.organization.update).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { requireTwoFactor: true },
    });
    const audit = db.auditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe('org.two_factor.required');
    expect(audit.actorUserId).toBe('u1');
    expect(audit.meta).toEqual({ organizationId: 'o1', requireTwoFactor: true });
    expect(JSON.stringify(audit)).not.toContain('secret');
  });

  it('refuses a role that cannot manage the organization, and rolls back when the audit fails', async () => {
    expect(
      await setRequireTwoFactor({
        organizationId: 'o1',
        requireTwoFactor: true,
        actor: { ...actor, role: 'manager' },
      }),
    ).toEqual({ error: 'forbidden' });
    expect(db.$transaction).not.toHaveBeenCalled();

    db.auditLog.create.mockRejectedValue(new Error('audit down'));
    await expect(
      setRequireTwoFactor({ organizationId: 'o1', requireTwoFactor: false, actor }),
    ).rejects.toThrow('audit down');
  });
});
