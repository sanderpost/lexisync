/**
 * AUTH-01: Hardened magic-link-in-email login.
 *
 * - 256-bit cryptographically random URL-safe token (randomBytes(32).toString('base64url')).
 * - Only the SHA-256 hex hash is stored in MagicLinkToken.
 * - Max 5 minutes TTL.
 * - Single-use: atomically marked consumed via updateMany(where: { tokenHash, consumedAt: null, expiresAt: { gt: now } }).
 * - Creating a new token invalidates all prior unused tokens for that user/email.
 * - No user enumeration: requestMagicLink returns no account existence signal.
 * - 2FA-aware: users with TOTP enabled must complete TOTP; orgs requiring 2FA gate to /settings#two-factor.
 * - Audit log events: auth.magic_link.requested, auth.magic_link.success, auth.magic_link.failure.
 */
import { createHash, randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { createOrganization } from '@/lib/auth';
import { isLocalAuthEnabled } from '@/lib/deploy-mode';
import { isValidEmail, normalizeEmail } from '@/lib/password-reset';
import { isSmtpConfiguredAsync, sendMail } from '@/lib/smtp';
import { writeAuditLog } from '@/lib/audit-log';
import { twoFactorGatePath } from '@/lib/two-factor-gate';
import { authText, resolveAuthLang, type AuthLang } from '@/lib/auth-i18n';

export const MAGIC_LINK_TTL_MS = 5 * 60 * 1000;

export function hashMagicLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function magicLinkUrl(base: string, token: string, returnTo?: string): string {
  const cleanBase = base.replace(/\/$/, '');
  const params = new URLSearchParams({ token });
  if (returnTo && returnTo !== '/dashboard') {
    params.set('returnTo', returnTo);
  }
  return `${cleanBase}/login/magic?${params.toString()}`;
}

export function magicLinkMailText(
  url: string,
  lng: AuthLang = 'en',
): { subject: string; text: string } {
  return {
    subject: authText(lng, 'magicLink.mailSubject'),
    text: [
      authText(lng, 'magicLink.mailIntro'),
      '',
      authText(lng, 'magicLink.mailOpenLink'),
      url,
      '',
      authText(lng, 'magicLink.mailExpiry'),
      authText(lng, 'magicLink.mailIgnore'),
    ].join('\n'),
  };
}

async function ensureOrgForMagicUser(userId: string, email: string, name?: string | null) {
  const existing = await prisma.membership.findFirst({
    where: { userId },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing.organizationId;

  const orgName =
    (name && `${name.split(' ')[0]}'s workspace`) || `${email.split('@')[0]} workspace`;
  const org = await createOrganization(orgName);
  await prisma.membership.create({
    data: { userId, organizationId: org.id, role: 'owner' },
  });
  return org.id;
}

/**
 * Create a single-use 5-minute magic-link token for a user.
 * Any earlier unused tokens for this user or email are invalidated first.
 */
export async function createMagicLinkToken(opts: {
  userId: string;
  email: string;
  ip?: string | null;
  now?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const now = opts.now ?? new Date();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + MAGIC_LINK_TTL_MS);
  const email = normalizeEmail(opts.email);

  await prisma.magicLinkToken.updateMany({
    where: {
      OR: [{ userId: opts.userId }, { email }],
      consumedAt: null,
    },
    data: { consumedAt: now },
  });

  await prisma.magicLinkToken.create({
    data: {
      userId: opts.userId,
      email,
      tokenHash: hashMagicLinkToken(token),
      expiresAt,
      createdIp: opts.ip || undefined,
    },
  });

  return { token, expiresAt };
}

/**
 * Handle a magic-link request without leaking whether the account exists.
 */
export async function requestMagicLink(opts: {
  email: unknown;
  baseUrl: string;
  returnTo?: string;
  ip?: string | null;
  userAgent?: string | null;
  cookieLocale?: string | null;
  acceptLanguage?: string | null;
  now?: Date;
}): Promise<void> {
  const email = normalizeEmail(opts.email);
  if (!isValidEmail(email)) return;

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, locale: true, disabledAt: true },
  });

  const eligible = Boolean(user && !user.disabledAt);
  await writeAuditLog({
    action: 'auth.magic_link.requested',
    actorUserId: eligible ? user?.id : undefined,
    actorEmail: email,
    targetUserId: eligible ? user?.id : undefined,
    targetEmail: email,
    ip: opts.ip,
    userAgent: opts.userAgent,
    meta: { accountFound: eligible },
  });

  if (!eligible || !user) return;
  if (!isLocalAuthEnabled()) return;
  if (!(await isSmtpConfiguredAsync())) return;

  const { token } = await createMagicLinkToken({
    userId: user.id,
    email: user.email,
    ip: opts.ip,
    now: opts.now,
  });

  const url = magicLinkUrl(opts.baseUrl, token, opts.returnTo);
  const lng = resolveAuthLang({
    userLocale: user.locale,
    stored: opts.cookieLocale,
    acceptLanguage: opts.acceptLanguage,
  });
  const mail = magicLinkMailText(url, lng);
  await sendMail({ to: user.email, subject: mail.subject, text: mail.text });
}

export type VerifyMagicLinkResult =
  | {
      ok: true;
      user: {
        id: string;
        email: string;
        name: string | null;
        image: string | null;
        isPlatformAdmin: boolean;
      };
      organizationId: string;
      totpRequired: boolean;
      twoFactorSetupPath: string | null;
    }
  | {
      ok: false;
      error: 'magic_link_invalid';
    };

/**
 * Atomically consume a magic-link token and resolve the user + 2FA requirements.
 */
export async function verifyMagicLinkToken(opts: {
  token: string;
  ip?: string | null;
  userAgent?: string | null;
  now?: Date;
}): Promise<VerifyMagicLinkResult> {
  const now = opts.now ?? new Date();
  const raw = typeof opts.token === 'string' ? opts.token.trim() : '';
  if (!raw || raw.length > 512) {
    await writeAuditLog({
      action: 'auth.magic_link.failure',
      ip: opts.ip,
      userAgent: opts.userAgent,
      meta: { reason: 'missing_token' },
    });
    return { ok: false, error: 'magic_link_invalid' };
  }

  const tokenHash = hashMagicLinkToken(raw);
  const consumed = await prisma.magicLinkToken.updateMany({
    where: {
      tokenHash,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });

  if (consumed.count !== 1) {
    await writeAuditLog({
      action: 'auth.magic_link.failure',
      ip: opts.ip,
      userAgent: opts.userAgent,
      meta: { reason: 'invalid_or_expired' },
    });
    return { ok: false, error: 'magic_link_invalid' };
  }

  const row = await prisma.magicLinkToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          isPlatformAdmin: true,
          disabledAt: true,
          totpEnabledAt: true,
        },
      },
    },
  });

  if (!row || !row.user || row.user.disabledAt) {
    await writeAuditLog({
      action: 'auth.magic_link.failure',
      targetUserId: row?.userId,
      targetEmail: row?.email,
      ip: opts.ip,
      userAgent: opts.userAgent,
      meta: { reason: 'account_disabled' },
    });
    return { ok: false, error: 'magic_link_invalid' };
  }

  const organizationId = await ensureOrgForMagicUser(row.user.id, row.user.email, row.user.name);
  const totpRequired = Boolean(row.user.totpEnabledAt);
  let twoFactorSetupPath: string | null = null;

  if (!totpRequired) {
    await prisma.user.update({
      where: { id: row.user.id },
      data: { lastLoginAt: now },
    });
    twoFactorSetupPath = await twoFactorGatePath(row.user.id, organizationId);
  }

  return {
    ok: true,
    user: {
      id: row.user.id,
      email: row.user.email,
      name: row.user.name,
      image: row.user.image,
      isPlatformAdmin: row.user.isPlatformAdmin,
    },
    organizationId,
    totpRequired,
    twoFactorSetupPath,
  };
}
