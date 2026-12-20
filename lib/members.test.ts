import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  user: { findUnique: vi.fn(), create: vi.fn() },
  membership: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  invitation: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  organization: { findUnique: vi.fn() },
  apiCredential: { updateMany: vi.fn() },
  $transaction: vi.fn(async (fn: any) => fn(db)),
};
const audit = vi.fn();
const notifyInvited = vi.fn();
const sendMail = vi.fn();
let smtp = true;
let localAuth = true;
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (...a: unknown[]) => audit(...a) }));
vi.mock('@/lib/notification-events', () => ({
  notifyInvited: (...a: unknown[]) => notifyInvited(...a),
}));
vi.mock('@/lib/smtp', () => ({
  isSmtpConfigured: () => smtp,
  isSmtpConfiguredAsync: async () => smtp,
  sendMail: (...a: unknown[]) => sendMail(...a),
}));
vi.mock('@/lib/deploy-mode', () => ({
  isLocalAuthEnabled: () => localAuth,
  isPublicSignupEnabled: () => false,
}));

const m = await import('./members');

const NOW = new Date('2026-12-15T12:00:00Z');
const OWNER: any = { userId: 'u-owner', email: 'o@x.nl', role: 'owner', via: 'dashboard' };
const ADMIN: any = { ...OWNER, userId: 'u-admin', email: 'a@x.nl', role: 'admin' };
const KEY: any = { userId: null, email: null, role: 'owner', via: 'api' };

const INV = {
  id: 'inv1',
  organizationId: 'org1',
  email: 'new@x.nl',
  role: 'translator',
  languages: ['nl', 'de'],
  expiresAt: new Date('2099-12-20T00:00:00Z'),
  acceptedAt: null,
  revokedAt: null,
  organization: { name: 'Acme' },
};

beforeEach(() => {
  vi.clearAllMocks();
  smtp = true;
  localAuth = true;
  delete process.env.LIMIT_MAX_MEMBERS;
  db.user.findUnique.mockResolvedValue(null);
  db.membership.count.mockResolvedValue(1);
  db.invitation.count.mockResolvedValue(0);
  db.invitation.updateMany.mockResolvedValue({ count: 1 });
  db.invitation.create.mockResolvedValue({ id: 'inv-new' });
  db.invitation.findUnique.mockResolvedValue(INV);
  db.organization.findUnique.mockResolvedValue({ name: 'Acme' });
  db.apiCredential.updateMany.mockResolvedValue({ count: 2 });
  sendMail.mockResolvedValue(undefined);
});
afterEach(() => {
  delete process.env.LIMIT_MAX_MEMBERS;
});

describe('roles and helpers (P2-01)', () => {
  it('knows the roles and who may manage whom', () => {
    expect(m.isMemberRole('admin')).toBe(true);
    expect(m.isMemberRole('translator')).toBe(true);
    expect(m.isMemberRole('member')).toBe(true); // legacy alias for manager
    expect(m.isMemberRole('god')).toBe(false);
    expect(m.parseRole('member')).toBe('manager');
    expect(m.parseRole(5)).toBeNull();
    expect(m.isMemberRole(5)).toBe(false);
    expect(m.canManageMembers('owner')).toBe(true);
    expect(m.canManageMembers('admin')).toBe(true);
    expect(m.canManageMembers('member')).toBe(false);
    expect(m.canManageMembers(null)).toBe(false);
    expect(m.mayTouchRole('owner', 'owner')).toBe(true);
    expect(m.mayTouchRole('admin', 'admin')).toBe(true);
    expect(m.mayTouchRole('admin', 'owner')).toBe(false);
    expect(m.mayTouchRole('manager', 'viewer')).toBe(false);
    expect(m.mayTouchRole('member', 'viewer')).toBe(false);
    expect(m.mayTouchRole(undefined, 'viewer')).toBe(false);
    expect(m.mayTouchRole('admin', 'translator')).toBe(true);
  });

  it('hashes tokens, builds links and mail text in both languages', () => {
    expect(m.hashInviteToken('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(m.inviteUrl('https://ls.example/', 'a b')).toBe('https://ls.example/invite?token=a%20b');
    const en = m.inviteMailText({
      url: 'https://u',
      orgName: 'Acme',
      inviter: 'a@x.nl',
      role: 'admin',
    });
    expect(en.subject).toBe('a@x.nl invited you to Acme on LexiSync');
    expect(en.text).toContain('as admin');
    expect(en.text).toContain('https://u');
    const nl = m.inviteMailText(
      { url: 'https://u', orgName: 'Acme', inviter: 'a@x.nl', role: 'viewer' },
      'nl',
    );
    expect(nl.subject).toContain('heeft je uitgenodigd voor Acme');
    expect(nl.text).toContain('met de rol lezer');
    expect(nl.text).not.toContain('{{');
    expect(en.text).not.toContain('{{');
  });
});

describe('listMembers', () => {
  it('lists members with last activity and pending invitations', async () => {
    db.membership.findMany.mockResolvedValue([
      {
        role: 'owner',
        languages: [],
        createdAt: new Date('2026-01-01T00:00:00Z'),
        user: {
          id: 'u1',
          name: 'A',
          email: 'a@x.nl',
          lastLoginAt: new Date('2026-12-14T08:00:00Z'),
          totpEnabledAt: new Date('2026-12-14T09:00:00Z'),
        },
      },
      {
        role: 'member', // legacy name of manager
        languages: [],
        createdAt: new Date('2026-02-01T00:00:00Z'),
        user: { id: 'u2', name: null, email: 'b@x.nl', lastLoginAt: null },
      },
      {
        role: 'mystery',
        languages: ['nl'],
        createdAt: new Date('2026-03-01T00:00:00Z'),
        user: { id: 'u3', name: 'C', email: 'c@x.nl', lastLoginAt: null },
      },
      {
        role: 'translator',
        languages: ['nl'],
        createdAt: new Date('2026-04-01T00:00:00Z'),
        user: { id: 'u4', name: 'D', email: 'd@x.nl', lastLoginAt: null },
      },
    ]);
    db.invitation.findMany.mockResolvedValue([
      {
        id: 'i1',
        email: 'c@x.nl',
        role: 'admin',
        languages: [],
        expiresAt: new Date('2026-12-20T00:00:00Z'),
        createdAt: new Date('2026-12-13T00:00:00Z'),
        invitedByEmail: 'a@x.nl',
      },
    ]);
    const res = await m.listMembers('org1', NOW);
    expect(res.members).toEqual([
      {
        userId: 'u1',
        name: 'A',
        email: 'a@x.nl',
        role: 'owner',
        languages: [],
        joinedAt: '2026-01-01T00:00:00.000Z',
        lastActiveAt: '2026-12-14T08:00:00.000Z',
        totpEnabled: true,
      },
      {
        userId: 'u2',
        name: null,
        email: 'b@x.nl',
        role: 'manager',
        languages: [],
        joinedAt: '2026-02-01T00:00:00.000Z',
        lastActiveAt: null,
        totpEnabled: false,
      },
      expect.objectContaining({ userId: 'u3', role: 'viewer' }),
      expect.objectContaining({ userId: 'u4', role: 'translator', languages: ['nl'] }),
    ]);
    expect(res.invitations[0]).toMatchObject({ id: 'i1', email: 'c@x.nl', invitedBy: 'a@x.nl' });
    expect(db.invitation.findMany.mock.calls[0][0].where).toMatchObject({
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: NOW },
    });
  });
});

describe('inviteMember', () => {
  const base = { organizationId: 'org1', baseUrl: 'https://ls.example', now: NOW };

  it('validates the address, the role and the actor rights', async () => {
    expect(
      await m.inviteMember({ ...base, email: 'nope', role: 'member', actor: OWNER }),
    ).toMatchObject({
      ok: false,
      error: 'invalid_email',
      status: 400,
    });
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'god', actor: OWNER }),
    ).toMatchObject({
      error: 'invalid_role',
    });
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'owner', actor: ADMIN }),
    ).toMatchObject({
      error: 'forbidden',
      status: 403,
    });
    expect(db.invitation.create).not.toHaveBeenCalled();
  });

  it('refuses people who are already members, and hits the member limit', async () => {
    db.user.findUnique.mockResolvedValue({ locale: null, memberships: [{ id: 'm1' }] });
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER }),
    ).toMatchObject({
      error: 'already_member',
      status: 409,
    });
    db.user.findUnique.mockResolvedValue({ locale: null, memberships: [] });
    process.env.LIMIT_MAX_MEMBERS = '2';
    db.membership.count.mockResolvedValue(1);
    db.invitation.count.mockResolvedValue(1);
    const r = await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER });
    expect(r).toMatchObject({ error: 'member_limit', status: 409 });
    expect((r as any).message).toContain('LIMIT_MAX_MEMBERS');
    // another open invitation for the same address does not count (it is replaced)
    expect(db.invitation.count.mock.calls[0][0].where.email).toEqual({ not: 'a@x.nl' });
    db.invitation.count.mockResolvedValue(0);
    expect(
      (await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER })).ok,
    ).toBe(true);
  });

  it('fails for an unknown organization', async () => {
    db.organization.findUnique.mockResolvedValue(null);
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER }),
    ).toMatchObject({
      error: 'not_found',
      status: 404,
    });
  });

  it('creates a single-use link valid 7 days, replaces open invitations, mails it, and audits', async () => {
    const r: any = await m.inviteMember({
      ...base,
      email: '  New@X.nl ',
      role: 'admin',
      actor: OWNER,
    });
    expect(r.ok).toBe(true);
    expect(r.emailed).toBe(true);
    expect(r.invitation).toMatchObject({ id: 'inv-new', email: 'new@x.nl', role: 'admin' });
    expect(r.invitation.expiresAt).toBe('2026-12-22T12:00:00.000Z');
    const token = new URL(r.url).searchParams.get('token')!;
    expect(r.url.startsWith('https://ls.example/invite?token=')).toBe(true);
    const created = db.invitation.create.mock.calls[0][0].data;
    expect(created.tokenHash).toBe(m.hashInviteToken(token));
    expect(JSON.stringify(created)).not.toContain(token);
    expect(created).toMatchObject({
      organizationId: 'org1',
      email: 'new@x.nl',
      invitedById: 'u-owner',
    });
    expect(db.invitation.updateMany.mock.calls[0][0]).toMatchObject({
      where: { organizationId: 'org1', email: 'new@x.nl', acceptedAt: null, revokedAt: null },
      data: { revokedAt: NOW },
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'new@x.nl',
        subject: 'o@x.nl invited you to Acme on LexiSync',
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.member.invite',
        actorUserId: 'u-owner',
        targetEmail: 'new@x.nl',
        meta: expect.objectContaining({ role: 'admin', emailed: true, via: 'dashboard' }),
      }),
    );
  });

  it('adds an in-app notice for an existing account only', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'u-known', locale: 'nl', memberships: [] });
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'manager', actor: OWNER });
    expect(notifyInvited).toHaveBeenCalledWith({
      userId: 'u-known',
      organizationId: 'org1',
      orgName: 'Acme',
      inviter: 'o@x.nl',
      role: 'manager',
    });
    notifyInvited.mockClear();
    db.user.findUnique.mockResolvedValue(null);
    await m.inviteMember({ ...base, email: 'new@x.nl', role: 'manager', actor: KEY });
    expect(notifyInvited).not.toHaveBeenCalled();
  });

  it('mails in the invitee locale, else the given language; works without SMTP or when mail fails', async () => {
    db.user.findUnique.mockResolvedValue({ locale: 'nl', memberships: [] });
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER, lng: 'en' });
    expect(sendMail.mock.calls[0][0].subject).toContain('heeft je uitgenodigd');
    db.user.findUnique.mockResolvedValue(null);
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: KEY, lng: 'nl' });
    expect(sendMail.mock.calls[1][0].subject).toContain('Acme');
    expect(sendMail.mock.calls[1][0].subject).toContain('heeft je uitgenodigd');
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: KEY });
    expect(sendMail.mock.calls[2][0].subject).toBe('Acme invited you to Acme on LexiSync');

    smtp = false;
    sendMail.mockClear();
    const noSmtp: any = await m.inviteMember({
      ...base,
      email: 'a@x.nl',
      role: 'member',
      actor: KEY,
    });
    expect(noSmtp).toMatchObject({ ok: true, emailed: false });
    expect(sendMail).not.toHaveBeenCalled();
    expect(audit).toHaveBeenLastCalledWith(
      expect.objectContaining({ actorUserId: null, meta: expect.objectContaining({ via: 'api' }) }),
    );

    smtp = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sendMail.mockRejectedValueOnce(new Error('boom'));
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: KEY }),
    ).toMatchObject({
      ok: true,
      emailed: false,
    });
    sendMail.mockRejectedValueOnce('weird');
    expect(
      await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: KEY }),
    ).toMatchObject({
      emailed: false,
    });
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('defaults the invitation time to now', async () => {
    const r: any = await m.inviteMember({
      organizationId: 'org1',
      baseUrl: 'https://ls.example',
      email: 'a@x.nl',
      role: 'member',
      actor: OWNER,
    });
    expect(new Date(r.invitation.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86400000);
  });
});

describe('revokeInvitation', () => {
  it('revokes a pending invitation, within the actor rights', async () => {
    db.invitation.findFirst.mockResolvedValue(null);
    expect(
      await m.revokeInvitation({ organizationId: 'org1', invitationId: 'x', actor: OWNER }),
    ).toMatchObject({
      error: 'not_found',
      status: 404,
    });
    db.invitation.findFirst.mockResolvedValue({ id: 'i1', email: 'c@x.nl', role: 'owner' });
    expect(
      await m.revokeInvitation({ organizationId: 'org1', invitationId: 'i1', actor: ADMIN }),
    ).toMatchObject({
      error: 'forbidden',
    });
    expect(
      await m.revokeInvitation({
        organizationId: 'org1',
        invitationId: 'i1',
        actor: OWNER,
        now: NOW,
      }),
    ).toEqual({ ok: true });
    expect(db.invitation.update).toHaveBeenCalledWith({
      where: { id: 'i1' },
      data: { revokedAt: NOW },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'org.member.invite_revoke' }),
    );
    await m.revokeInvitation({ organizationId: 'org1', invitationId: 'i1', actor: OWNER });
    expect(db.invitation.update.mock.calls[1][0].data.revokedAt).toBeInstanceOf(Date);
  });
});

const MEMBERSHIP = (role: string, languages: string[] = []) => ({
  id: 'm1',
  role,
  languages,
  user: { email: 'b@x.nl', name: 'B' },
});

describe('changeMemberRole', () => {
  const call = (role: unknown, actor = OWNER) =>
    m.changeMemberRole({ organizationId: 'org1', userId: 'u2', role, actor });

  it('validates and checks rights', async () => {
    expect(await call('god')).toMatchObject({ error: 'invalid_role', status: 400 });
    db.membership.findUnique.mockResolvedValue(null);
    expect(await call('admin')).toMatchObject({ error: 'not_found', status: 404 });
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('owner'));
    expect(await call('member', ADMIN)).toMatchObject({ error: 'forbidden' });
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('member'));
    expect(await call('owner', ADMIN)).toMatchObject({ error: 'forbidden' });
  });

  it('keeps at least one owner', async () => {
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('owner'));
    db.membership.count.mockResolvedValue(1);
    expect(await call('admin')).toMatchObject({ error: 'last_owner', status: 409 });
    expect(db.membership.update).not.toHaveBeenCalled();
    db.membership.count.mockResolvedValue(2);
    expect(await call('admin')).toEqual({ ok: true, role: 'admin', languages: [] });
    expect(db.membership.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { role: 'admin', languages: [] },
    });
  });

  it('changes a role with an audit line; the same role is a no-op', async () => {
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('member'));
    expect(await call('admin', ADMIN)).toEqual({ ok: true, role: 'admin', languages: [] });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.member.role_change',
        actorUserId: 'u-admin',
        targetUserId: 'u2',
        meta: expect.objectContaining({ from: 'manager', to: 'admin' }),
      }),
    );
    db.membership.update.mockClear();
    // 'member' is the old name of 'manager': the same role, nothing to write
    expect(await call('manager')).toEqual({ ok: true, role: 'manager', languages: [] });
    expect(db.membership.update).not.toHaveBeenCalled();
  });
});

describe('removeMember', () => {
  const call = (actor = OWNER) =>
    m.removeMember({ organizationId: 'org1', userId: 'u2', actor, now: NOW });

  it('checks existence, rights and the last owner', async () => {
    db.membership.findUnique.mockResolvedValue(null);
    expect(await call()).toMatchObject({ error: 'not_found' });
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('owner'));
    expect(await call(ADMIN)).toMatchObject({ error: 'forbidden' });
    db.membership.count.mockResolvedValue(1);
    expect(await call()).toMatchObject({ error: 'last_owner', status: 409 });
    expect(db.membership.delete).not.toHaveBeenCalled();
  });

  it('removes the membership and revokes the API keys that member created in the organization', async () => {
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('member'));
    expect(await call(ADMIN)).toEqual({ ok: true, revokedKeys: 2 });
    expect(db.membership.delete).toHaveBeenCalledWith({ where: { id: 'm1' } });
    expect(db.apiCredential.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', createdById: 'u2', revokedAt: null },
      data: { revokedAt: NOW },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.member.remove',
        targetUserId: 'u2',
        meta: expect.objectContaining({ revokedKeys: 2, role: 'member' }),
      }),
    );
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('owner'));
    db.membership.count.mockResolvedValue(2);
    expect((await m.removeMember({ organizationId: 'org1', userId: 'u2', actor: OWNER })).ok).toBe(
      true,
    );
    expect(db.apiCredential.updateMany.mock.calls[1][0].data.revokedAt).toBeInstanceOf(Date);
  });
});

describe('previewInvitation', () => {
  it('only shows open invitations', async () => {
    expect(await m.previewInvitation(undefined)).toMatchObject({ error: 'invalid_token' });
    expect(await m.previewInvitation('  ')).toMatchObject({ error: 'invalid_token' });
    db.invitation.findUnique.mockResolvedValue(null);
    expect(await m.previewInvitation('t')).toMatchObject({ error: 'invalid_token' });
    db.invitation.findUnique.mockResolvedValue({ ...INV, acceptedAt: NOW });
    expect(await m.previewInvitation('t', NOW)).toMatchObject({ ok: false });
    db.invitation.findUnique.mockResolvedValue({ ...INV, revokedAt: NOW });
    expect(await m.previewInvitation('t', NOW)).toMatchObject({ ok: false });
    db.invitation.findUnique.mockResolvedValue({ ...INV, expiresAt: NOW });
    expect(await m.previewInvitation('t', NOW)).toMatchObject({ ok: false });
    expect(db.invitation.findUnique.mock.calls[0][0].where.tokenHash).toBe(m.hashInviteToken('t'));
  });

  it('shows the organization, address and role, and whether an account exists', async () => {
    expect(await m.previewInvitation('t', NOW)).toEqual({
      ok: true,
      organization: 'Acme',
      email: 'new@x.nl',
      role: 'translator',
      languages: ['nl', 'de'],
      expiresAt: '2099-12-20T00:00:00.000Z',
      accountExists: false,
      localAuth: true,
    });
    db.user.findUnique.mockResolvedValue({ id: 'u9' });
    localAuth = false;
    expect(await m.previewInvitation('t')).toMatchObject({ accountExists: true, localAuth: false });
  });
});

describe('acceptInvitation', () => {
  const USER = { id: 'u9', email: 'New@X.nl', name: 'N', disabledAt: null };
  const call = () => m.acceptInvitation({ token: 't', userId: 'u9', now: NOW, ip: '1.1.1.1' });
  beforeEach(() => {
    db.user.findUnique.mockResolvedValue(USER);
    db.membership.findUnique.mockResolvedValue(null);
    db.membership.create.mockResolvedValue({});
  });

  it('refuses invalid tokens, unknown or disabled users and a different email', async () => {
    db.invitation.findUnique.mockResolvedValue(null);
    expect(await call()).toMatchObject({ error: 'invalid_token' });
    db.invitation.findUnique.mockResolvedValue(INV);
    db.user.findUnique.mockResolvedValue(null);
    expect(await call()).toMatchObject({ error: 'forbidden', status: 403 });
    db.user.findUnique.mockResolvedValue({ ...USER, disabledAt: NOW });
    expect(await call()).toMatchObject({ error: 'forbidden' });
    db.user.findUnique.mockResolvedValue({ ...USER, email: 'other@x.nl' });
    expect(await call()).toMatchObject({ error: 'email_mismatch', status: 403 });
    expect(db.membership.create).not.toHaveBeenCalled();
  });

  it('respects the member limit', async () => {
    process.env.LIMIT_MAX_MEMBERS = '3';
    db.membership.count.mockResolvedValue(3);
    expect(await call()).toMatchObject({ error: 'member_limit', status: 409 });
    db.membership.count.mockResolvedValue(2);
    expect((await call()).ok).toBe(true);
  });

  it('adds the membership with the invited role, once', async () => {
    expect(await call()).toEqual({ ok: true, organizationId: 'org1' });
    expect(db.invitation.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'inv1', acceptedAt: null, revokedAt: null },
      data: { acceptedAt: NOW, acceptedById: 'u9' },
    });
    expect(db.membership.create).toHaveBeenCalledWith({
      data: { userId: 'u9', organizationId: 'org1', role: 'translator', languages: ['nl', 'de'] },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.member.invite_accept',
        actorUserId: 'u9',
        meta: expect.objectContaining({ newAccount: false, role: 'translator' }),
      }),
    );
    // a second use of the same link loses the claim
    db.invitation.updateMany.mockResolvedValue({ count: 0 });
    db.membership.create.mockClear();
    expect(await call()).toMatchObject({ error: 'invalid_token' });
    expect(db.membership.create).not.toHaveBeenCalled();
  });

  it('keeps the role of someone who is already a member', async () => {
    db.membership.findUnique.mockResolvedValue({ id: 'm1' });
    expect((await call()).ok).toBe(true);
    expect(db.membership.create).not.toHaveBeenCalled();
    expect(db.invitation.updateMany).toHaveBeenCalled();
    const r = await m.acceptInvitation({ token: 't', userId: 'u9' });
    expect(r.ok).toBe(true);
  });
});

describe('registerWithInvitation', () => {
  const call = (extra: Record<string, unknown> = {}) =>
    m.registerWithInvitation({
      token: 't',
      name: ' Nina ',
      password: 'correct horse',
      now: NOW,
      ...extra,
    });
  beforeEach(() => {
    db.user.create.mockResolvedValue({ id: 'u-new', email: 'new@x.nl', name: 'Nina' });
    db.invitation.update.mockResolvedValue({});
    db.membership.create.mockResolvedValue({});
  });

  it('checks local auth, password, token, existing account and limit', async () => {
    localAuth = false;
    expect(await call()).toMatchObject({ error: 'local_auth_disabled', status: 403 });
    localAuth = true;
    expect(await call({ password: 'short' })).toMatchObject({ error: 'password_invalid' });
    expect(await call({ password: 5 })).toMatchObject({ error: 'password_invalid' });
    db.invitation.findUnique.mockResolvedValue(null);
    expect(await call()).toMatchObject({ error: 'invalid_token' });
    db.invitation.findUnique.mockResolvedValue(INV);
    db.user.findUnique.mockResolvedValue({ id: 'u1' });
    expect(await call()).toMatchObject({ error: 'account_exists', status: 409 });
    db.user.findUnique.mockResolvedValue(null);
    process.env.LIMIT_MAX_MEMBERS = '1';
    db.membership.count.mockResolvedValue(1);
    expect(await call()).toMatchObject({ error: 'member_limit' });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('creates the account for the invited address, with a hashed password and no personal workspace', async () => {
    const r: any = await call({ ip: '1.1.1.1' });
    expect(r).toEqual({
      ok: true,
      organizationId: 'org1',
      user: { id: 'u-new', email: 'new@x.nl', name: 'Nina' },
    });
    const data = db.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ email: 'new@x.nl', name: 'Nina', emailVerified: NOW });
    expect(data.passwordHash).toMatch(/^scrypt/);
    expect(data.passwordHash).not.toContain('correct horse');
    expect(db.membership.create).toHaveBeenCalledWith({
      data: {
        userId: 'u-new',
        organizationId: 'org1',
        role: 'translator',
        languages: ['nl', 'de'],
      },
    });
    expect(db.invitation.update).toHaveBeenCalledWith({
      where: { id: 'inv1' },
      data: { acceptedById: 'u-new' },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.member.invite_accept',
        meta: expect.objectContaining({ newAccount: true }),
      }),
    );
  });

  it('uses the email name when no name is given, and defaults the time', async () => {
    await m.registerWithInvitation({ token: 't', password: 'correct horse' });
    expect(db.user.create.mock.calls[0][0].data.name).toBe('new');
    await m.registerWithInvitation({ token: 't', name: '  ', password: 'correct horse' });
    expect(db.user.create.mock.calls[1][0].data.name).toBe('new');
  });

  it('handles a lost claim, a unique-email race and other errors', async () => {
    db.invitation.updateMany.mockResolvedValue({ count: 0 });
    expect(await call()).toMatchObject({ error: 'invalid_token' });
    expect(db.user.create).not.toHaveBeenCalled();
    db.invitation.updateMany.mockResolvedValue({ count: 1 });
    db.user.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    expect(await call()).toMatchObject({ error: 'account_exists' });
    db.user.create.mockRejectedValueOnce(new Error('db down'));
    await expect(call()).rejects.toThrow('db down');
    db.user.create.mockRejectedValueOnce(null);
    await expect(call()).rejects.toBeNull();
  });
});

describe('roles with languages (P2-02)', () => {
  const base = { organizationId: 'org1', baseUrl: 'https://ls.example', now: NOW };

  it('stores the assigned languages of translators and reviewers, and none for other roles', async () => {
    await m.inviteMember({
      ...base,
      email: 'a@x.nl',
      role: 'translator',
      languages: [' nl ', 'NL', 'de-DE'],
      actor: ADMIN,
    });
    expect(db.invitation.create.mock.calls[0][0].data).toMatchObject({
      role: 'translator',
      languages: ['nl', 'de-DE'],
    });
    await m.inviteMember({
      ...base,
      email: 'a@x.nl',
      role: 'developer',
      languages: ['nl'],
      actor: OWNER,
    });
    expect(db.invitation.create.mock.calls[1][0].data).toMatchObject({
      role: 'developer',
      languages: [],
    });
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'member', actor: OWNER });
    expect(db.invitation.create.mock.calls[2][0].data).toMatchObject({ role: 'manager' });
    await m.inviteMember({ ...base, email: 'a@x.nl', role: 'reviewer', actor: OWNER });
    expect(db.invitation.create.mock.calls[3][0].data.languages).toEqual([]);
  });

  it('refuses bad language lists', async () => {
    for (const languages of ['nl', ['not a code'], [5], Array(201).fill('nl')]) {
      expect(
        await m.inviteMember({
          ...base,
          email: 'a@x.nl',
          role: 'translator',
          languages,
          actor: OWNER,
        }),
      ).toMatchObject({ error: 'invalid_languages', status: 400 });
    }
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('viewer'));
    expect(
      await m.changeMemberRole({
        organizationId: 'org1',
        userId: 'u2',
        role: 'translator',
        languages: ['!'],
        actor: OWNER,
      }),
    ).toMatchObject({ error: 'invalid_languages' });
  });

  it('changes languages, keeps them when only the role changes between scoped roles, drops them otherwise', async () => {
    const change = (role: string, languages?: unknown) =>
      m.changeMemberRole({ organizationId: 'org1', userId: 'u2', role, languages, actor: OWNER });
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('translator', ['nl']));
    expect(await change('translator', ['nl', 'de'])).toEqual({
      ok: true,
      role: 'translator',
      languages: ['nl', 'de'],
    });
    expect(db.membership.update).toHaveBeenLastCalledWith({
      where: { id: 'm1' },
      data: { role: 'translator', languages: ['nl', 'de'] },
    });
    // reviewer keeps the languages of the translator when none are sent
    expect(await change('reviewer')).toMatchObject({ languages: ['nl'] });
    // nothing changed: nothing written
    db.membership.update.mockClear();
    expect(await change('translator')).toMatchObject({ languages: ['nl'] });
    expect(db.membership.update).not.toHaveBeenCalled();
    // to a role without languages: dropped
    expect(await change('developer', ['nl'])).toMatchObject({ role: 'developer', languages: [] });
    // from a role without languages to a scoped role without any: starts empty
    db.membership.findUnique.mockResolvedValue(MEMBERSHIP('viewer'));
    expect(await change('translator')).toMatchObject({ languages: [] });
  });
});
