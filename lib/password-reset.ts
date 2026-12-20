/**
 * P1-06: password reset for local (email/password) accounts.
 *
 * - Tokens are random, single-use, valid 60 minutes, and stored as SHA-256 only.
 * - "Forgot password" (with SMTP) records every request and allows at most
 *   RESET_LIMIT requests per RESET_WINDOW_MS per email and per IP. The response
 *   is always the same, whether or not the account exists or the limit is hit.
 * - Without SMTP a platform admin generates a copyable link instead.
 * - A successful reset sets User.sessionsValidAfter, so every session issued
 *   before it is rejected (see lib/session.ts).
 */
import { createHash, randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { hashPassword, validatePasswordStrength } from '@/lib/password';
import { writeAuditLog } from '@/lib/audit-log';
import { isSmtpConfiguredAsync, sendMail } from '@/lib/smtp';
import { authText, resolveAuthLang, type AuthLang } from '@/lib/auth-i18n';

export const RESET_TTL_MS = 60 * 60 * 1000;
export const RESET_LIMIT = 5;
export const RESET_WINDOW_MS = 60 * 60 * 1000;

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 320 && email.includes('@');
}

/** Base URL for links in emails: NEXT_PUBLIC_APP_URL, else the request origin. */
export function appBaseUrl(req: Request): string {
  const env = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  return env || new URL(req.url).origin;
}

export function resetUrl(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
}

/** Create a reset token for a user; older unused tokens of that user stop working. */
export async function createResetToken(
  userId: string,
  via: 'self' | 'admin',
  createdById: string | null,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + RESET_TTL_MS);
  await prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: now },
  });
  await prisma.passwordResetToken.create({
    data: {
      userId,
      tokenHash: hashResetToken(token),
      expiresAt,
      createdVia: via,
      createdById,
    },
  });
  return { token, expiresAt };
}

/**
 * Language of the reset email: User.locale, then the lexisync.lng cookie, then
 * Accept-Language, then English. Callers that pass only `lng` keep that language
 * unless the user has a stored locale.
 */
export function resetMailLang(
  userLocale: string | null | undefined,
  opts: { lng?: AuthLang; cookieLocale?: string | null; acceptLanguage?: string | null },
): AuthLang {
  if (opts.cookieLocale !== undefined || opts.acceptLanguage !== undefined) {
    return resolveAuthLang({
      userLocale,
      stored: opts.cookieLocale,
      acceptLanguage: opts.acceptLanguage,
    });
  }
  if (userLocale) return resolveAuthLang({ userLocale });
  return opts.lng ?? 'en';
}

/** Reset email in `lng` (English by default), from the bundled auth copy. */
export function resetMailText(
  url: string,
  lng: AuthLang = 'en',
): { subject: string; text: string } {
  return {
    subject: authText(lng, 'mail.subject'),
    text: [
      authText(lng, 'mail.intro'),
      '',
      authText(lng, 'mail.openLink'),
      url,
      '',
      authText(lng, 'mail.ignore'),
    ].join('\n'),
  };
}

/**
 * Record a forgot-password request and tell whether it is within the limits.
 * The attempt is recorded before counting, so the current request counts too.
 */
export async function recordAttemptAndCheckLimit(
  email: string,
  ip: string,
  now = new Date(),
): Promise<boolean> {
  await prisma.passwordResetAttempt.create({ data: { email, ip, createdAt: now } });
  const since = new Date(now.getTime() - RESET_WINDOW_MS);
  const [byEmail, byIp] = await Promise.all([
    prisma.passwordResetAttempt.count({ where: { email, createdAt: { gt: since } } }),
    prisma.passwordResetAttempt.count({ where: { ip, createdAt: { gt: since } } }),
  ]);
  // Opportunistic cleanup of old rows.
  void prisma.passwordResetAttempt
    .deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * RESET_WINDOW_MS) } } })
    .catch(() => undefined);
  return byEmail <= RESET_LIMIT && byIp <= RESET_LIMIT;
}

/**
 * Handle "forgot password". Never throws for mail errors and never reveals
 * whether the email belongs to an account.
 */
export async function requestPasswordReset(opts: {
  email: unknown;
  ip: string;
  baseUrl: string;
  userAgent?: string | null;
  /** Language of the reset email when the user has no stored locale (see resolveAuthLang). */
  lng?: AuthLang;
  /** `lexisync.lng` cookie from the request; used after User.locale. */
  cookieLocale?: string | null;
  /** `Accept-Language` header from the request; used after the cookie. */
  acceptLanguage?: string | null;
}): Promise<void> {
  const email = normalizeEmail(opts.email);
  if (!isValidEmail(email)) return;
  const allowed = await recordAttemptAndCheckLimit(email, opts.ip);
  if (!allowed || !(await isSmtpConfiguredAsync())) return;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, passwordHash: true, disabledAt: true, locale: true },
  });
  if (!user || user.disabledAt || !user.passwordHash) return;
  const { token } = await createResetToken(user.id, 'self', null);
  try {
    await sendMail({
      to: user.email,
      ...resetMailText(resetUrl(opts.baseUrl, token), resetMailLang(user.locale, opts)),
    });
  } catch (e) {
    console.error('[password-reset] sending mail failed', e instanceof Error ? e.message : e);
  }
  await writeAuditLog({
    action: 'auth.password_reset.request',
    actorUserId: user.id,
    actorEmail: user.email,
    targetUserId: user.id,
    targetEmail: user.email,
    ip: opts.ip,
    userAgent: opts.userAgent,
    meta: { via: 'self' },
  });
}

/** Platform admin: make a copyable reset link for a local account. */
export async function adminCreateResetLink(opts: {
  userId: string;
  admin: { id: string; email: string };
  baseUrl: string;
  ip?: string | null;
}): Promise<{ url: string; expiresAt: Date } | { error: string; status: number }> {
  const user = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { id: true, email: true, passwordHash: true, disabledAt: true },
  });
  if (!user) return { error: 'user_not_found', status: 404 };
  if (user.disabledAt) return { error: 'user_disabled', status: 400 };
  if (!user.passwordHash) return { error: 'oauth_only_account', status: 400 };
  const { token, expiresAt } = await createResetToken(user.id, 'admin', opts.admin.id);
  await writeAuditLog({
    action: 'auth.password_reset.link_created',
    actorUserId: opts.admin.id,
    actorEmail: opts.admin.email,
    targetUserId: user.id,
    targetEmail: user.email,
    ip: opts.ip,
    meta: { via: 'admin', expiresAt: expiresAt.toISOString() },
  });
  return { url: resetUrl(opts.baseUrl, token), expiresAt };
}

export type ResetResult = { ok: true } | { ok: false; error: string; status: number };

/** Use a reset token to set a new password. Single use; invalidates all sessions. */
export async function resetPassword(opts: {
  token: unknown;
  password: unknown;
  ip?: string | null;
  userAgent?: string | null;
  now?: Date;
}): Promise<ResetResult> {
  const token = typeof opts.token === 'string' ? opts.token.trim() : '';
  const password = typeof opts.password === 'string' ? opts.password : '';
  if (!token) return { ok: false, error: 'invalid_token', status: 400 };
  if (validatePasswordStrength(password)) {
    return { ok: false, error: 'password_invalid', status: 400 };
  }
  const now = opts.now ?? new Date();
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    select: {
      id: true,
      userId: true,
      usedAt: true,
      expiresAt: true,
      createdVia: true,
      user: { select: { email: true, disabledAt: true } },
    },
  });
  if (!row || row.usedAt || row.expiresAt <= now || row.user.disabledAt) {
    return { ok: false, error: 'invalid_token', status: 400 };
  }
  const passwordHash = hashPassword(password);
  const claimed = await prisma.$transaction(async (tx) => {
    // Claim the token atomically: a concurrent second use sees usedAt set.
    const res = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: now },
    });
    if (res.count !== 1) return false;
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, sessionsValidAfter: now },
    });
    // Any other outstanding link for this user stops working too.
    await tx.passwordResetToken.updateMany({
      where: { userId: row.userId, usedAt: null },
      data: { usedAt: now },
    });
    return true;
  });
  if (!claimed) return { ok: false, error: 'invalid_token', status: 400 };
  await writeAuditLog({
    action: 'auth.password_reset.complete',
    actorUserId: row.userId,
    actorEmail: row.user.email,
    targetUserId: row.userId,
    targetEmail: row.user.email,
    ip: opts.ip,
    userAgent: opts.userAgent,
    meta: { via: row.createdVia, sessionsInvalidated: true },
  });
  return { ok: true };
}

/** True when a session issued at `issuedAt` (ms) was invalidated by a reset. */
export function sessionInvalidated(
  sessionsValidAfter: Date | null | undefined,
  issuedAt: number | undefined,
): boolean {
  if (!sessionsValidAfter) return false;
  // Cookies from before P1-06 carry no issue time: treat them as older.
  if (typeof issuedAt !== 'number') return true;
  return issuedAt < sessionsValidAfter.getTime();
}
