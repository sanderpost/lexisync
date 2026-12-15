import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  organization: { findUnique: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { twoFactorGatePath, TOTP_SETUP_PATH } = await import('./two-factor-gate');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('two-factor setup guidance (P2-08)', () => {
  it('sends a member without 2FA to settings when the organization requires it', async () => {
    expect(await twoFactorGatePath('u1', null)).toBeNull();
    expect(await twoFactorGatePath('u1', undefined)).toBeNull();

    db.organization.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(null);
    expect(await twoFactorGatePath('u1', 'o1')).toBeNull();

    db.organization.findUnique.mockResolvedValue({ requireTwoFactor: false });
    db.user.findUnique.mockResolvedValue({ totpEnabledAt: null });
    expect(await twoFactorGatePath('u1', 'o1')).toBeNull();

    db.organization.findUnique.mockResolvedValue({ requireTwoFactor: true });
    db.user.findUnique.mockResolvedValue({ totpEnabledAt: new Date() });
    expect(await twoFactorGatePath('u1', 'o1')).toBeNull();

    db.user.findUnique.mockResolvedValue({ totpEnabledAt: null });
    expect(await twoFactorGatePath('u1', 'o1')).toBe(TOTP_SETUP_PATH);
    db.user.findUnique.mockResolvedValue(null);
    expect(await twoFactorGatePath('u1', 'o1')).toBe(TOTP_SETUP_PATH);
  });
});
