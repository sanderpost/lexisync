import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@/lib/password';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn() },
  membership: { findFirst: vi.fn(), create: vi.fn() },
  organization: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { loginLocalUser } = await import('./local-auth');

const password = 'correct-horse-battery';
const baseUser = {
  id: 'u1',
  email: 'a@b.nl',
  name: 'A',
  image: null,
  isPlatformAdmin: false,
  passwordHash: hashPassword(password),
  disabledAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LOCAL_AUTH = 'true';
  db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
  db.user.update.mockResolvedValue({});
});

describe('local login and TOTP (P2-08)', () => {
  it('does not stamp last login when a second factor is still required', async () => {
    db.user.findUnique.mockResolvedValue({ ...baseUser, totpEnabledAt: new Date() });
    const result = await loginLocalUser({ email: ' A@b.nl ', password });
    expect(result.totpRequired).toBe(true);
    expect(result.organizationId).toBe('o1');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('stamps last login when two-factor is off', async () => {
    db.user.findUnique.mockResolvedValue({ ...baseUser, totpEnabledAt: null });
    const result = await loginLocalUser({ email: 'a@b.nl', password });
    expect(result.totpRequired).toBe(false);
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { lastLoginAt: expect.any(Date) },
    });
  });

  it('rejects a wrong password before looking at two-factor', async () => {
    db.user.findUnique.mockResolvedValue({ ...baseUser, totpEnabledAt: new Date() });
    await expect(loginLocalUser({ email: 'a@b.nl', password: 'not-the-password' })).rejects.toThrow(
      'invalid_credentials',
    );
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
