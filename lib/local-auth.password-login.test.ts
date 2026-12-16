import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { hashPassword } from '@/lib/password';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn() },
  membership: { findFirst: vi.fn(), create: vi.fn() },
  organization: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { adminCreateLocalUser, loginLocalUser, registerLocalUser } = await import('./local-auth');

const password = 'correct-horse-battery';
const user = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada',
  image: null,
  isPlatformAdmin: false,
  passwordHash: hashPassword(password),
  disabledAt: null,
  totpEnabledAt: null,
};

describe('password sign-in switch (P2-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LOCAL_AUTH = 'true';
    delete process.env.PASSWORD_LOGIN_DISABLED;
    db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
    db.user.update.mockResolvedValue({});
    db.user.findUnique.mockResolvedValue(user);
  });
  afterEach(() => {
    delete process.env.PASSWORD_LOGIN_DISABLED;
  });

  it('leaves a normal password login unchanged when the switch is unset', async () => {
    const result = await loginLocalUser({ email: 'ada@example.com', password });
    expect(result.user.id).toBe('u1');
    expect(result.totpRequired).toBe(false);
    expect(db.user.update).toHaveBeenCalled();
  });

  it('refuses a non-administrator and still signs in an instance administrator', async () => {
    process.env.PASSWORD_LOGIN_DISABLED = 'true';
    await expect(loginLocalUser({ email: 'ada@example.com', password })).rejects.toThrow(
      'local_auth_disabled',
    );
    expect(db.user.update).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValue({ ...user, isPlatformAdmin: true });
    await expect(
      loginLocalUser({ email: 'ada@example.com', password: 'wrong-password-1' }),
    ).rejects.toThrow('invalid_credentials');
    const result = await loginLocalUser({ email: 'ada@example.com', password });
    expect(result.user.isPlatformAdmin).toBe(true);
    expect(db.user.update).toHaveBeenCalled();
  });

  it('still allows the first account and an administrator-created account', async () => {
    process.env.PASSWORD_LOGIN_DISABLED = 'true';
    db.user.count.mockResolvedValue(3);
    db.user.findUnique.mockResolvedValue(null);
    await expect(
      registerLocalUser({ email: 'new@example.com', password, name: 'New' }),
    ).rejects.toThrow('local_auth_disabled');
    expect(db.user.create).not.toHaveBeenCalled();

    db.user.count.mockResolvedValue(0);
    db.user.create.mockResolvedValue({
      id: 'u2',
      email: 'new@example.com',
      name: 'New',
      image: null,
      isPlatformAdmin: true,
    });
    const bootstrap = await registerLocalUser({ email: 'new@example.com', password, name: 'New' });
    expect(bootstrap.user.id).toBe('u2');

    db.user.count.mockResolvedValue(3);
    await adminCreateLocalUser({ email: 'other@example.com', password, name: 'Other' });
    expect(db.user.create).toHaveBeenCalledTimes(2);
  });

  it('does not apply the switch to API key checks', () => {
    const src = readFileSync(path.join(__dirname, 'auth.ts'), 'utf8');
    expect(src).not.toContain('PASSWORD_LOGIN_DISABLED');
    expect(src).not.toContain('isPasswordLoginDisabled');
  });
});
