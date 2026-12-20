/**
 * P2-01: team members and invitations.
 *
 * - An invitation is for one email address and one role (owner | admin | member). The token is
 *   random, single use, valid for 7 days, and only its SHA-256 is stored.
 * - It is accepted by a signed-in account with the same email, or by creating a new local account
 *   from the link (the email is fixed to the invited address).
 * - Owners manage everyone. Admins manage admins and members, never owners. The last owner of an
 *   organization can neither be removed nor demoted.
 * - Removing a member deletes the membership and revokes the API credentials that member created
 *   in that organization. Their sessions for it stop working through the membership check in
 *   lib/session.ts.
 * - LIMIT_MAX_MEMBERS caps members plus pending invitations per organization.
 */
import { createHash, randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { hashPassword, validatePasswordStrength } from '@/lib/password';
import { writeAuditLog } from '@/lib/audit-log';
import { isSmtpConfiguredAsync, sendMail } from '@/lib/smtp';
import { notifyInvited } from '@/lib/notification-events';
import { authText, type AuthLang } from '@/lib/auth-i18n';
import { getLimits, isUnlimited, limitMessage } from '@/lib/limits';
import { isLocalAuthEnabled } from '@/lib/deploy-mode';
import { isValidEmail, normalizeEmail } from '@/lib/password-reset';
import {
  ROLES,
  isLanguageScoped,
  normalizeLanguageList,
  normalizeRole,
  type Role,
} from '@/lib/permissions';

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MEMBER_ROLES = ROLES;
export type MemberRole = Role;

export type MemberActor = {
  userId: string | null;
  email: string | null;
  role: MemberRole;
  /** dashboard session or an organization API key */
  via: 'dashboard' | 'api';
  ip?: string | null;
  userAgent?: string | null;
};

export type Fail = { ok: false; error: string; status: number; message?: string };
const fail = (error: string, status: number, message?: string): Fail => ({
  ok: false,
  error,
  status,
  ...(message ? { message } : {}),
});

/** A role from a request or an old row; the legacy 'member' stands for 'manager' (P2-02). */
export function parseRole(value: unknown): MemberRole | null {
  return typeof value === 'string' ? normalizeRole(value) : null;
}

export function isMemberRole(value: unknown): value is MemberRole {
  return parseRole(value) !== null;
}

/** Languages only matter for translators and reviewers; others always get none stored. */
function languagesFor(role: MemberRole, value: unknown): string[] | null {
  const list = normalizeLanguageList(value);
  if (list === null) return null;
  return isLanguageScoped(role) ? list : [];
}

/** Owners and admins manage members and invitations. */
export function canManageMembers(role: string | null | undefined): boolean {
  const r = normalizeRole(role);
  return r === 'owner' || r === 'admin';
}

/** May `actor` grant, change or remove a member who has (or gets) `role`? Admins never touch owners. */
export function mayTouchRole(actorRole: string | null | undefined, role: string): boolean {
  const actor = normalizeRole(actorRole);
  if (actor === 'owner') return true;
  return actor === 'admin' && normalizeRole(role) !== 'owner';
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function inviteUrl(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/invite?token=${encodeURIComponent(token)}`;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');
}

/** Invitation email in `lng` (English by default), from the bundled auth copy. */
export function inviteMailText(
  opts: { url: string; orgName: string; inviter: string; role: string },
  lng: AuthLang = 'en',
): { subject: string; text: string } {
  const vars = {
    org: opts.orgName,
    inviter: opts.inviter,
    role: authText(lng, `invite.role.${opts.role}`),
  };
  return {
    subject: fill(authText(lng, 'invite.mail.subject'), vars),
    text: [
      fill(authText(lng, 'invite.mail.intro'), vars),
      '',
      authText(lng, 'invite.mail.openLink'),
      opts.url,
      '',
      fill(authText(lng, 'invite.mail.ignore'), vars),
    ].join('\n'),
  };
}

function lastActive(u: { lastLoginAt: Date | null }): string | null {
  return u.lastLoginAt ? u.lastLoginAt.toISOString() : null;
}

/** Members and pending (not accepted, revoked or expired) invitations of an organization. */
export async function listMembers(organizationId: string, now = new Date()) {
  const [rows, invites] = await Promise.all([
    prisma.membership.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        languages: true,
        createdAt: true,
        user: {
          select: { id: true, name: true, email: true, lastLoginAt: true, totpEnabledAt: true },
        },
      },
    }),
    prisma.invitation.findMany({
      where: { organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        role: true,
        languages: true,
        expiresAt: true,
        createdAt: true,
        invitedByEmail: true,
      },
    }),
  ]);
  return {
    members: rows.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: normalizeRole(m.role) ?? 'viewer',
      languages: m.languages,
      joinedAt: m.createdAt.toISOString(),
      lastActiveAt: lastActive(m.user),
      totpEnabled: Boolean(m.user.totpEnabledAt),
    })),
    invitations: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: normalizeRole(i.role) ?? 'viewer',
      languages: i.languages,
      expiresAt: i.expiresAt.toISOString(),
      createdAt: i.createdAt.toISOString(),
      invitedBy: i.invitedByEmail,
    })),
  };
}

function audit(
  action: string,
  actor: Pick<MemberActor, 'userId' | 'email' | 'via' | 'ip' | 'userAgent'>,
  target: { userId?: string | null; email?: string | null; name?: string | null },
  meta: Record<string, string | number | boolean | null>,
) {
  return writeAuditLog({
    action,
    actorUserId: actor.userId,
    actorEmail: actor.email,
    targetUserId: target.userId,
    targetEmail: target.email,
    targetName: target.name,
    ip: actor.ip,
    userAgent: actor.userAgent,
    meta: { ...meta, via: actor.via },
  });
}

async function limitReached(organizationId: string, now: Date, skipEmail?: string) {
  const { maxMembers } = getLimits();
  if (isUnlimited(maxMembers)) return null;
  const [members, pending] = await Promise.all([
    prisma.membership.count({ where: { organizationId } }),
    prisma.invitation.count({
      where: {
        organizationId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
        ...(skipEmail ? { email: { not: skipEmail } } : {}),
      },
    }),
  ]);
  return members + pending >= maxMembers
    ? limitMessage('Member', maxMembers, 'LIMIT_MAX_MEMBERS')
    : null;
}

export type InviteResult =
  | {
      ok: true;
      invitation: {
        id: string;
        email: string;
        role: MemberRole;
        languages: string[];
        expiresAt: string;
      };
      url: string;
      emailed: boolean;
    }
  | Fail;

/** Create an invitation (replacing an open one for the same address) and mail it when SMTP is set. */
export async function inviteMember(opts: {
  organizationId: string;
  email: unknown;
  role: unknown;
  /** Assigned languages for a translator or reviewer. */
  languages?: unknown;
  actor: MemberActor;
  baseUrl: string;
  /** Mail language when the invitee has no stored locale. */
  lng?: AuthLang;
  now?: Date;
}): Promise<InviteResult> {
  const now = opts.now ?? new Date();
  const email = normalizeEmail(opts.email);
  if (!isValidEmail(email)) return fail('invalid_email', 400);
  const role = parseRole(opts.role);
  if (!role) return fail('invalid_role', 400);
  const languages = languagesFor(role, opts.languages);
  if (!languages) return fail('invalid_languages', 400);
  if (!mayTouchRole(opts.actor.role, role)) return fail('forbidden', 403);

  const existing = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      locale: true,
      memberships: { where: { organizationId: opts.organizationId }, select: { id: true } },
    },
  });
  if (existing?.memberships.length) return fail('already_member', 409);
  const limit = await limitReached(opts.organizationId, now, email);
  if (limit) return fail('member_limit', 409, limit);

  const org = await prisma.organization.findUnique({
    where: { id: opts.organizationId },
    select: { name: true },
  });
  if (!org) return fail('not_found', 404);

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const invitation = await prisma.$transaction(async (tx) => {
    await tx.invitation.updateMany({
      where: { organizationId: opts.organizationId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    return tx.invitation.create({
      data: {
        organizationId: opts.organizationId,
        email,
        role,
        languages,
        tokenHash: hashInviteToken(token),
        expiresAt,
        invitedById: opts.actor.userId,
        invitedByEmail: opts.actor.email,
      },
      select: { id: true },
    });
  });

  const url = inviteUrl(opts.baseUrl, token);
  if (existing) {
    void notifyInvited({
      userId: existing.id,
      organizationId: opts.organizationId,
      orgName: org.name,
      inviter: opts.actor.email || org.name,
      role,
    });
  }
  let emailed = false;
  if (await isSmtpConfiguredAsync()) {
    const lng = ((existing?.locale as AuthLang | null) || opts.lng || 'en') as AuthLang;
    try {
      await sendMail({
        to: email,
        ...inviteMailText(
          {
            url,
            orgName: org.name,
            inviter: opts.actor.email || org.name,
            role,
          },
          lng,
        ),
      });
      emailed = true;
    } catch (e) {
      console.error('[invite] sending mail failed', e instanceof Error ? e.message : e);
    }
  }
  await audit(
    'org.member.invite',
    opts.actor,
    { email },
    {
      organizationId: opts.organizationId,
      invitationId: invitation.id,
      role,
      languages: languages.join(','),
      emailed,
    },
  );
  return {
    ok: true,
    invitation: {
      id: invitation.id,
      email,
      role,
      languages,
      expiresAt: expiresAt.toISOString(),
    },
    url,
    emailed,
  };
}

export async function revokeInvitation(opts: {
  organizationId: string;
  invitationId: string;
  actor: MemberActor;
  now?: Date;
}): Promise<{ ok: true } | Fail> {
  const inv = await prisma.invitation.findFirst({
    where: {
      id: opts.invitationId,
      organizationId: opts.organizationId,
      acceptedAt: null,
      revokedAt: null,
    },
    select: { id: true, email: true, role: true },
  });
  if (!inv) return fail('not_found', 404);
  if (!mayTouchRole(opts.actor.role, inv.role)) return fail('forbidden', 403);
  await prisma.invitation.update({
    where: { id: inv.id },
    data: { revokedAt: opts.now ?? new Date() },
  });
  await audit(
    'org.member.invite_revoke',
    opts.actor,
    { email: inv.email },
    {
      organizationId: opts.organizationId,
      invitationId: inv.id,
    },
  );
  return { ok: true };
}

async function ownerCount(organizationId: string): Promise<number> {
  return prisma.membership.count({ where: { organizationId, role: 'owner' } });
}

export async function changeMemberRole(opts: {
  organizationId: string;
  userId: string;
  role: unknown;
  /** Languages for a translator or reviewer; left as they are when omitted and the role stays language-scoped. */
  languages?: unknown;
  actor: MemberActor;
}): Promise<{ ok: true; role: MemberRole; languages: string[] } | Fail> {
  const role = parseRole(opts.role);
  if (!role) return fail('invalid_role', 400);
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: opts.userId, organizationId: opts.organizationId } },
    select: {
      id: true,
      role: true,
      languages: true,
      user: { select: { email: true, name: true } },
    },
  });
  if (!m) return fail('not_found', 404);
  const current = normalizeRole(m.role);
  const languages =
    opts.languages === undefined && isLanguageScoped(role) && isLanguageScoped(current)
      ? m.languages
      : languagesFor(role, opts.languages);
  if (!languages) return fail('invalid_languages', 400);
  if (!mayTouchRole(opts.actor.role, m.role) || !mayTouchRole(opts.actor.role, role)) {
    return fail('forbidden', 403);
  }
  const sameLanguages =
    languages.length === m.languages.length && languages.every((l, i) => l === m.languages[i]);
  if (current === role && sameLanguages) return { ok: true, role, languages };
  if (current === 'owner' && role !== 'owner' && (await ownerCount(opts.organizationId)) <= 1) {
    return fail('last_owner', 409);
  }
  await prisma.membership.update({ where: { id: m.id }, data: { role, languages } });
  await audit(
    'org.member.role_change',
    opts.actor,
    { userId: opts.userId, email: m.user.email, name: m.user.name },
    {
      organizationId: opts.organizationId,
      from: current ?? m.role,
      to: role,
      languages: languages.join(','),
    },
  );
  return { ok: true, role, languages };
}

export async function removeMember(opts: {
  organizationId: string;
  userId: string;
  actor: MemberActor;
  now?: Date;
}): Promise<{ ok: true; revokedKeys: number } | Fail> {
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: opts.userId, organizationId: opts.organizationId } },
    select: { id: true, role: true, user: { select: { email: true, name: true } } },
  });
  if (!m) return fail('not_found', 404);
  if (!mayTouchRole(opts.actor.role, m.role)) return fail('forbidden', 403);
  if (m.role === 'owner' && (await ownerCount(opts.organizationId)) <= 1) {
    return fail('last_owner', 409);
  }
  const now = opts.now ?? new Date();
  const revokedKeys = await prisma.$transaction(async (tx) => {
    await tx.membership.delete({ where: { id: m.id } });
    const res = await tx.apiCredential.updateMany({
      where: { organizationId: opts.organizationId, createdById: opts.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return res.count;
  });
  await audit(
    'org.member.remove',
    opts.actor,
    { userId: opts.userId, email: m.user.email, name: m.user.name },
    {
      organizationId: opts.organizationId,
      role: m.role,
      revokedKeys,
    },
  );
  return { ok: true, revokedKeys };
}

type OpenInvitation = {
  id: string;
  organizationId: string;
  email: string;
  role: string;
  languages: string[];
  expiresAt: Date;
  organization: { name: string };
};

async function findOpenInvitation(token: unknown, now: Date): Promise<OpenInvitation | null> {
  const t = typeof token === 'string' ? token.trim() : '';
  if (!t) return null;
  const inv = await prisma.invitation.findUnique({
    where: { tokenHash: hashInviteToken(t) },
    select: {
      id: true,
      organizationId: true,
      email: true,
      role: true,
      languages: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
      organization: { select: { name: true } },
    },
  });
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= now) return null;
  return inv;
}

/** What the invite page shows for a token. */
export async function previewInvitation(
  token: unknown,
  now = new Date(),
): Promise<
  | {
      ok: true;
      organization: string;
      email: string;
      role: string;
      languages: string[];
      expiresAt: string;
      accountExists: boolean;
      localAuth: boolean;
    }
  | Fail
> {
  const inv = await findOpenInvitation(token, now);
  if (!inv) return fail('invalid_token', 400);
  const user = await prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } });
  return {
    ok: true,
    organization: inv.organization.name,
    email: inv.email,
    role: normalizeRole(inv.role) ?? 'viewer',
    languages: inv.languages,
    expiresAt: inv.expiresAt.toISOString(),
    accountExists: Boolean(user),
    localAuth: isLocalAuthEnabled(),
  };
}

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

/** Accept with an existing, signed-in account whose email is the invited address. */
export async function acceptInvitation(
  opts: { token: unknown; userId: string } & Ctx,
): Promise<{ ok: true; organizationId: string } | Fail> {
  const now = opts.now ?? new Date();
  const inv = await findOpenInvitation(opts.token, now);
  if (!inv) return fail('invalid_token', 400);
  const user = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { id: true, email: true, name: true, disabledAt: true },
  });
  if (!user || user.disabledAt) return fail('forbidden', 403);
  if (user.email.toLowerCase() !== inv.email) return fail('email_mismatch', 403);
  const already = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: user.id, organizationId: inv.organizationId } },
    select: { id: true },
  });
  if (!already) {
    const members = await prisma.membership.count({
      where: { organizationId: inv.organizationId },
    });
    const { maxMembers } = getLimits();
    if (!isUnlimited(maxMembers) && members >= maxMembers) {
      return fail('member_limit', 409, limitMessage('Member', maxMembers, 'LIMIT_MAX_MEMBERS'));
    }
  }
  const claimed = await prisma.$transaction(async (tx) => {
    const res = await tx.invitation.updateMany({
      where: { id: inv.id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: now, acceptedById: user.id },
    });
    if (res.count !== 1) return false;
    if (!already) {
      await tx.membership.create({
        data: {
          userId: user.id,
          organizationId: inv.organizationId,
          role: normalizeRole(inv.role) ?? 'viewer',
          languages: inv.languages,
        },
      });
    }
    return true;
  });
  if (!claimed) return fail('invalid_token', 400);
  await audit(
    'org.member.invite_accept',
    {
      userId: user.id,
      email: user.email,
      via: 'dashboard',
      ip: opts.ip,
      userAgent: opts.userAgent,
    },
    { userId: user.id, email: user.email, name: user.name },
    { organizationId: inv.organizationId, invitationId: inv.id, role: inv.role, newAccount: false },
  );
  return { ok: true, organizationId: inv.organizationId };
}

/** Accept by creating a new local account for the invited address (no personal workspace). */
export async function registerWithInvitation(
  opts: { token: unknown; name?: unknown; password: unknown } & Ctx,
): Promise<
  | { ok: true; organizationId: string; user: { id: string; email: string; name: string | null } }
  | Fail
> {
  if (!isLocalAuthEnabled()) return fail('local_auth_disabled', 403);
  const password = typeof opts.password === 'string' ? opts.password : '';
  if (validatePasswordStrength(password)) return fail('password_invalid', 400);
  const now = opts.now ?? new Date();
  const inv = await findOpenInvitation(opts.token, now);
  if (!inv) return fail('invalid_token', 400);
  if (await prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } })) {
    return fail('account_exists', 409);
  }
  const { maxMembers } = getLimits();
  if (
    !isUnlimited(maxMembers) &&
    (await prisma.membership.count({ where: { organizationId: inv.organizationId } })) >= maxMembers
  ) {
    return fail('member_limit', 409, limitMessage('Member', maxMembers, 'LIMIT_MAX_MEMBERS'));
  }
  const name =
    (typeof opts.name === 'string' && opts.name.trim().slice(0, 200)) || inv.email.split('@')[0];
  const passwordHash = hashPassword(password);
  let user: { id: string; email: string; name: string | null } | null;
  try {
    user = await prisma.$transaction(async (tx) => {
      const res = await tx.invitation.updateMany({
        where: { id: inv.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: now },
      });
      if (res.count !== 1) return null;
      const created = await tx.user.create({
        data: { email: inv.email, name, passwordHash, emailVerified: now, lastLoginAt: now },
        select: { id: true, email: true, name: true },
      });
      await tx.invitation.update({ where: { id: inv.id }, data: { acceptedById: created.id } });
      await tx.membership.create({
        data: {
          userId: created.id,
          organizationId: inv.organizationId,
          role: normalizeRole(inv.role) ?? 'viewer',
          languages: inv.languages,
        },
      });
      return created;
    });
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'P2002') return fail('account_exists', 409);
    throw e;
  }
  if (!user) return fail('invalid_token', 400);
  await audit(
    'org.member.invite_accept',
    {
      userId: user.id,
      email: user.email,
      via: 'dashboard',
      ip: opts.ip,
      userAgent: opts.userAgent,
    },
    { userId: user.id, email: user.email, name: user.name },
    { organizationId: inv.organizationId, invitationId: inv.id, role: inv.role, newAccount: true },
  );
  return { ok: true, organizationId: inv.organizationId, user };
}
