import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  oidcIdentity: { findUnique: vi.fn(), create: vi.fn() },
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  membership: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  organization: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/auth', () => ({
  createOrganization: vi.fn(async () => ({ id: 'org-new' })),
}));

const { completeOidcLogin } = await import('./account');
const { createOrganization } = await import('@/lib/auth');

const linkedUser = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada',
  image: null,
  totpEnabledAt: null as Date | null,
  disabledAt: null as Date | null,
  isPlatformAdmin: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLATFORM_ADMIN_EMAILS;
  delete process.env.OIDC_DOMAIN_MAP;
  db.membership.findFirst.mockResolvedValue({ organizationId: 'o1' });
  db.user.update.mockResolvedValue({});
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
});

describe('OIDC account sign-in (P2-09)', () => {
  it('signs in a linked subject and does not stamp last login while two-factor is still required', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue({
      user: { ...linkedUser, totpEnabledAt: new Date('2026-01-01T00:00:00Z') },
    });
    const result = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-1',
      email: 'ada@example.com',
      emailVerified: true,
      name: null,
    });
    expect(result.user.id).toBe('u1');
    expect(result.user.totpEnabledAt).toEqual(new Date('2026-01-01T00:00:00Z'));
    expect(result.organizationId).toBe('o1');
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('stamps last login when two-factor is off, and creates a personal org when the user has none', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue({ user: linkedUser });
    db.membership.findFirst.mockResolvedValue(null);
    const result = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-1',
      email: 'other@example.com',
      emailVerified: false,
      name: 'Ada Lovelace',
    });
    expect(result.organizationId).toBe('org-new');
    expect(createOrganization).toHaveBeenCalled();
    expect(db.membership.create).toHaveBeenCalledWith({
      data: { userId: 'u1', organizationId: 'org-new', role: 'owner' },
    });
    const data = db.user.update.mock.calls[0][0].data;
    expect(data.lastLoginAt).toBeInstanceOf(Date);
    expect(data.name).toBe('Ada Lovelace');
  });

  it('refuses a disabled account', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue({
      user: { ...linkedUser, disabledAt: new Date() },
    });
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-1',
        email: 'ada@example.com',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('account_disabled');
  });

  it('refuses an unverified email before creating or linking, with a stable code', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'ada@example.com',
        emailVerified: false,
        name: null,
      }),
    ).rejects.toThrow('email_not_verified');
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.oidcIdentity.create).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValue(null);
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'new@example.com',
        emailVerified: false,
        name: null,
      }),
    ).rejects.toThrow('email_not_verified');
  });

  it('links a verified email to the existing account and refuses an unverified one', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(linkedUser);
    const result = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-new',
      email: 'Ada@Example.com',
      emailVerified: true,
      name: 'Ada',
    });
    expect(result.user.id).toBe('u1');
    expect(result.organizationId).toBe('o1');
    expect(db.oidcIdentity.create).toHaveBeenCalledWith({
      data: { userId: 'u1', issuer: 'https://id.example.com', subject: 'sub-new' },
    });
    expect(db.user.create).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValueOnce({ ...linkedUser, disabledAt: new Date() });
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-disabled',
        email: 'ada@example.com',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('account_disabled');

    db.oidcIdentity.create.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: 'P2002' }),
    );
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'ada@example.com',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('oidc_failed');
  });

  it('adds a verified domain to the mapped organization and does not grant owner or admin', async () => {
    process.env.OIDC_DOMAIN_MAP = 'example.com:acme:translator';
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockResolvedValue({
      id: 'u2',
      email: 'ada@example.com',
      name: 'Ada',
      image: null,
      totpEnabledAt: null,
    });
    db.organization.findUnique.mockResolvedValue({ id: 'org-acme' });
    db.membership.findUnique.mockResolvedValue(null);
    const created = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-new',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada',
    });
    expect(created.organizationId).toBe('org-acme');
    expect(db.membership.create).toHaveBeenCalledWith({
      data: { userId: 'u2', organizationId: 'org-acme', role: 'translator' },
    });
    expect(createOrganization).not.toHaveBeenCalled();

    db.oidcIdentity.findUnique.mockResolvedValue({ user: linkedUser });
    db.membership.findUnique.mockResolvedValue({ id: 'm-existing' });
    db.membership.create.mockClear();
    const again = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-1',
      email: 'ada@example.com',
      emailVerified: true,
      name: null,
    });
    expect(again.organizationId).toBe('org-acme');
    expect(db.membership.create).not.toHaveBeenCalled();
  });

  it('does not map an unverified email, and falls back when the organization is missing', async () => {
    process.env.OIDC_DOMAIN_MAP = 'example.com:acme:viewer';
    db.oidcIdentity.findUnique.mockResolvedValue({
      user: { ...linkedUser, totpEnabledAt: new Date() },
    });
    await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-1',
      email: 'ada@example.com',
      emailVerified: false,
      name: null,
    });
    expect(db.organization.findUnique).not.toHaveBeenCalled();

    db.oidcIdentity.findUnique.mockResolvedValue({ user: linkedUser });
    db.organization.findUnique.mockResolvedValue(null);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-1',
      email: 'ada@example.com',
      emailVerified: true,
      name: null,
    });
    expect(result.organizationId).toBe('o1');
    expect(db.membership.create).not.toHaveBeenCalled();
    expect(error.mock.calls.join(' ')).not.toContain('ada@example.com');
    error.mockRestore();
  });

  it('creates a user for a new verified email and stores no token', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockResolvedValue({
      id: 'u2',
      email: 'new@example.com',
      name: 'New',
      image: null,
      totpEnabledAt: null,
    });
    db.membership.findFirst.mockResolvedValue(null);
    const result = await completeOidcLogin({
      issuer: 'https://id.example.com',
      sub: 'sub-new',
      email: 'New@Example.com',
      emailVerified: true,
      name: 'New User',
    });
    expect(result.user.id).toBe('u2');
    expect(result.organizationId).toBe('org-new');
    expect(db.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'new@example.com',
          emailVerified: expect.any(Date),
          isPlatformAdmin: false,
        }),
      }),
    );
    expect(db.oidcIdentity.create).toHaveBeenCalledWith({
      data: { userId: 'u2', issuer: 'https://id.example.com', subject: 'sub-new' },
    });
    const stored = JSON.stringify(db.oidcIdentity.create.mock.calls);
    expect(stored).not.toMatch(/token|secret/i);
  });

  it('maps a unique-constraint race to oidc_email_in_use and rethrows other failures', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(null);
    db.$transaction.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'new@example.com',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('oidc_email_in_use');

    db.$transaction.mockRejectedValueOnce(new Error('db down'));
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'new@example.com',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('db down');
  });

  it('refuses a profile without an email or a subject', async () => {
    db.oidcIdentity.findUnique.mockResolvedValue(null);
    await expect(
      completeOidcLogin({
        issuer: 'https://id.example.com',
        sub: 'sub-new',
        email: 'not-an-email',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('oidc_email_missing');
    await expect(
      completeOidcLogin({
        issuer: '',
        sub: 'sub-new',
        email: 'a@b.co',
        emailVerified: true,
        name: null,
      }),
    ).rejects.toThrow('oidc_failed');
  });
});
