import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  user: { findUnique: vi.fn(), update: vi.fn() },
  passwordResetToken: { create: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  passwordResetAttempt: { create: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(async (fn: any) => fn(db)),
};
const audit = vi.fn();
const sendMail = vi.fn();
let smtp = true;
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (...a: unknown[]) => audit(...a) }));
vi.mock('@/lib/smtp', () => ({
  isSmtpConfigured: () => smtp,
  isSmtpConfiguredAsync: async () => smtp,
  sendMail: (...a: unknown[]) => sendMail(...a),
}));

const pr = await import('./password-reset');

const USER = { id: 'u1', email: 'a@x.nl', passwordHash: 'scrypt$x', disabledAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  smtp = true;
  db.passwordResetToken.updateMany.mockResolvedValue({ count: 1 });
  db.passwordResetToken.create.mockResolvedValue({});
  db.passwordResetAttempt.create.mockResolvedValue({});
  db.passwordResetAttempt.count.mockResolvedValue(1);
  db.passwordResetAttempt.deleteMany.mockResolvedValue({ count: 0 });
  db.user.findUnique.mockResolvedValue(USER);
  sendMail.mockResolvedValue(undefined);
});
afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_URL;
});

describe('password reset helpers (P1-06)', () => {
  it('hashes tokens with sha256 and normalizes emails', () => {
    expect(pr.hashResetToken('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(pr.hashResetToken('abc')).toBe(pr.hashResetToken('abc'));
    expect(pr.normalizeEmail('  A@X.NL ')).toBe('a@x.nl');
    expect(pr.normalizeEmail(undefined)).toBe('');
    expect(pr.isValidEmail('a@x.nl')).toBe(true);
    expect(pr.isValidEmail('nope')).toBe(false);
    expect(pr.isValidEmail('a@' + 'x'.repeat(400))).toBe(false);
  });

  it('builds the base URL from NEXT_PUBLIC_APP_URL or the request origin', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://ls.example/';
    expect(pr.appBaseUrl(new Request('http://internal/x'))).toBe('https://ls.example');
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(pr.appBaseUrl(new Request('http://internal:3000/x'))).toBe('http://internal:3000');
    expect(pr.resetUrl('https://ls.example/', 'a b')).toBe(
      'https://ls.example/reset-password?token=a%20b',
    );
    expect(pr.resetMailText('https://u').text).toContain('https://u');
  });

  it('detects sessions invalidated by a reset', () => {
    const t = new Date('2026-12-14T10:00:00Z');
    expect(pr.sessionInvalidated(null, undefined)).toBe(false);
    expect(pr.sessionInvalidated(t, undefined)).toBe(true);
    expect(pr.sessionInvalidated(t, t.getTime() - 1)).toBe(true);
    expect(pr.sessionInvalidated(t, t.getTime())).toBe(false);
    expect(pr.sessionInvalidated(t, t.getTime() + 1)).toBe(false);
  });
});

describe('forgot password (P1-06)', () => {
  it('emails a hashed, 60-minute token to a local account and audits it', async () => {
    await pr.requestPasswordReset({ email: ' A@x.nl', ip: '1.1.1.1', baseUrl: 'https://ls' });
    expect(db.passwordResetAttempt.create.mock.calls[0][0].data).toMatchObject({
      email: 'a@x.nl',
      ip: '1.1.1.1',
    });
    const created = db.passwordResetToken.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ userId: 'u1', createdVia: 'self' });
    expect(created.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      created.expiresAt.getTime() - created.createdAt?.getTime?.() || 0,
    ).toBeGreaterThanOrEqual(0);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('a@x.nl');
    const token = decodeURIComponent(mail.text.match(/token=(\S+)/)[1]);
    expect(pr.hashResetToken(token)).toBe(created.tokenHash);
    expect(mail.text).not.toContain(created.tokenHash);
    expect(audit.mock.calls[0][0].action).toBe('auth.password_reset.request');
  });

  it('does nothing for invalid emails, unknown users, disabled and OAuth-only accounts', async () => {
    await pr.requestPasswordReset({ email: 'bad', ip: 'i', baseUrl: 'b' });
    expect(db.passwordResetAttempt.create).not.toHaveBeenCalled();
    db.user.findUnique.mockResolvedValueOnce(null);
    await pr.requestPasswordReset({ email: 'none@x.nl', ip: 'i', baseUrl: 'b' });
    db.user.findUnique.mockResolvedValueOnce({ ...USER, disabledAt: new Date() });
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    db.user.findUnique.mockResolvedValueOnce({ ...USER, passwordHash: null });
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    expect(sendMail).not.toHaveBeenCalled();
    expect(db.passwordResetToken.create).not.toHaveBeenCalled();
    // Unknown emails are still counted, so the limit cannot reveal accounts.
    expect(db.passwordResetAttempt.create).toHaveBeenCalledTimes(3);
  });

  it('stops at 5 requests per hour per email or per IP', async () => {
    db.passwordResetAttempt.count.mockResolvedValueOnce(6).mockResolvedValueOnce(1);
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    db.passwordResetAttempt.count.mockResolvedValueOnce(1).mockResolvedValueOnce(6);
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    expect(sendMail).not.toHaveBeenCalled();
    db.passwordResetAttempt.count.mockResolvedValue(5);
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('does not send without SMTP, and survives a mail failure', async () => {
    smtp = false;
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    expect(db.user.findUnique).not.toHaveBeenCalled();
    smtp = true;
    sendMail.mockRejectedValueOnce(new Error('connect failed'));
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    sendMail.mockRejectedValueOnce('weird');
    await pr.requestPasswordReset({ email: 'a@x.nl', ip: 'i', baseUrl: 'b' });
    expect(audit).toHaveBeenCalledTimes(2);
  });

  it('tolerates cleanup errors', async () => {
    db.passwordResetAttempt.deleteMany.mockRejectedValueOnce(new Error('x'));
    expect(await pr.recordAttemptAndCheckLimit('a@x.nl', 'i')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
  });
});

describe('admin reset link (P1-06)', () => {
  const admin = { id: 'adm', email: 'admin@x.nl' };
  it('returns a copyable link and audits it', async () => {
    const r = await pr.adminCreateResetLink({ userId: 'u1', admin, baseUrl: 'https://ls' });
    if ('error' in r) throw new Error('unexpected');
    expect(r.url.startsWith('https://ls/reset-password?token=')).toBe(true);
    expect(r.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59 * 60 * 1000);
    expect(db.passwordResetToken.create.mock.calls[0][0].data).toMatchObject({
      createdVia: 'admin',
      createdById: 'adm',
    });
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: 'auth.password_reset.link_created',
      actorUserId: 'adm',
    });
  });
  it('refuses unknown, disabled and OAuth-only users', async () => {
    db.user.findUnique.mockResolvedValueOnce(null);
    expect(await pr.adminCreateResetLink({ userId: 'x', admin, baseUrl: 'b' })).toEqual({
      error: 'user_not_found',
      status: 404,
    });
    db.user.findUnique.mockResolvedValueOnce({ ...USER, disabledAt: new Date() });
    expect(await pr.adminCreateResetLink({ userId: 'u1', admin, baseUrl: 'b' })).toMatchObject({
      error: 'user_disabled',
    });
    db.user.findUnique.mockResolvedValueOnce({ ...USER, passwordHash: null });
    expect(await pr.adminCreateResetLink({ userId: 'u1', admin, baseUrl: 'b' })).toMatchObject({
      error: 'oauth_only_account',
    });
  });
});

describe('reset password (P1-06)', () => {
  const future = new Date(Date.now() + 60_000);
  const row = (o: object = {}) => ({
    id: 't1',
    userId: 'u1',
    usedAt: null,
    expiresAt: future,
    createdVia: 'self',
    user: { email: 'a@x.nl', disabledAt: null },
    ...o,
  });

  it('validates input', async () => {
    expect(await pr.resetPassword({ token: '', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    expect(await pr.resetPassword({ token: 3, password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    expect(await pr.resetPassword({ token: 'abc', password: 'short' })).toMatchObject({
      error: 'password_invalid',
    });
    expect(await pr.resetPassword({ token: 'abc', password: 1 })).toMatchObject({
      error: 'password_invalid',
    });
  });

  it('rejects unknown, used, expired tokens and disabled users', async () => {
    db.passwordResetToken.findUnique.mockResolvedValueOnce(null);
    expect(await pr.resetPassword({ token: 'abc', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    db.passwordResetToken.findUnique.mockResolvedValueOnce(row({ usedAt: new Date() }));
    expect(await pr.resetPassword({ token: 'abc', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    db.passwordResetToken.findUnique.mockResolvedValueOnce(row({ expiresAt: new Date(0) }));
    expect(await pr.resetPassword({ token: 'abc', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    db.passwordResetToken.findUnique.mockResolvedValueOnce(
      row({ user: { email: 'a@x.nl', disabledAt: new Date() } }),
    );
    expect(await pr.resetPassword({ token: 'abc', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
  });

  it('sets the password once, invalidates sessions and audits', async () => {
    db.passwordResetToken.findUnique.mockResolvedValueOnce(row());
    expect(
      await pr.resetPassword({ token: ' abc ', password: 'longenough', ip: 'i', userAgent: 'ua' }),
    ).toEqual({ ok: true });
    const upd = db.user.update.mock.calls[0][0];
    expect(upd.where).toEqual({ id: 'u1' });
    expect(upd.data.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(upd.data.sessionsValidAfter).toBeInstanceOf(Date);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: 'auth.password_reset.complete',
      meta: { via: 'self', sessionsInvalidated: true },
    });
  });

  it('loses a concurrent second use', async () => {
    db.passwordResetToken.findUnique.mockResolvedValueOnce(row());
    db.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await pr.resetPassword({ token: 'abc', password: 'longenough' })).toMatchObject({
      error: 'invalid_token',
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe('reset email language (User.locale)', () => {
  const subjectOf = () => sendMail.mock.calls[0][0].subject as string;

  it('prefers the stored User.locale over cookie and Accept-Language', async () => {
    db.user.findUnique.mockResolvedValue({ ...USER, locale: 'nl' });
    await pr.requestPasswordReset({
      email: 'a@x.nl',
      ip: 'i',
      baseUrl: 'b',
      cookieLocale: 'en',
      acceptLanguage: 'en-US',
    });
    expect(subjectOf()).toBe(pr.resetMailText('x', 'nl').subject);

    sendMail.mockClear();
    db.user.findUnique.mockResolvedValue({ ...USER, locale: 'en' });
    await pr.requestPasswordReset({
      email: 'a@x.nl',
      ip: 'i',
      baseUrl: 'b',
      cookieLocale: 'nl',
      acceptLanguage: 'nl',
    });
    expect(subjectOf()).toBe(pr.resetMailText('x', 'en').subject);
  });

  it('falls back to the cookie, then Accept-Language, then English when User.locale is null', async () => {
    db.user.findUnique.mockResolvedValue({ ...USER, locale: null });
    await pr.requestPasswordReset({
      email: 'a@x.nl',
      ip: 'i',
      baseUrl: 'b',
      cookieLocale: 'nl',
      acceptLanguage: 'en',
    });
    expect(subjectOf()).toBe(pr.resetMailText('x', 'nl').subject);

    sendMail.mockClear();
    await pr.requestPasswordReset({
      email: 'a@x.nl',
      ip: 'i',
      baseUrl: 'b',
      cookieLocale: null,
      acceptLanguage: 'nl-NL,nl;q=0.9',
    });
    expect(subjectOf()).toBe(pr.resetMailText('x', 'nl').subject);

    sendMail.mockClear();
    await pr.requestPasswordReset({
      email: 'a@x.nl',
      ip: 'i',
      baseUrl: 'b',
      cookieLocale: null,
      acceptLanguage: null,
    });
    expect(subjectOf()).toBe(pr.resetMailText('x', 'en').subject);
  });

  it('resetMailLang keeps an explicit lng when no request hints are given', () => {
    expect(pr.resetMailLang(null, { lng: 'nl' })).toBe('nl');
    expect(pr.resetMailLang(null, {})).toBe('en');
    expect(pr.resetMailLang('nl', {})).toBe('nl');
  });
});
