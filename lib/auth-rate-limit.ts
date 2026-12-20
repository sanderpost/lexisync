/**
 * P1-09 / AUTH-01: strict rate limits for login, registration, TOTP, and magic links.
 * Counted by the shared limiter (lib/rate-limit.ts): in memory by default, or in
 * Postgres when RATE_LIMIT_STORE=postgres, so limits hold across replicas (P1-07).
 */
import { clientIp, peekRateLimit, rateLimit, type RateLimitResult } from '@/lib/rate-limit';

export const AUTH_RATE_LIMIT = 10;
export const AUTH_RATE_WINDOW_MS = 15 * 60_000;

/** AUTH-01: password login failure limits (failures only, so valid E2E logins never trip). */
export const LOGIN_FAILURE_EMAIL_IP_LIMIT = 5;
export const LOGIN_FAILURE_IP_LIMIT = 25;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;

/** AUTH-01: magic-link request limits (per-email cooldown + 15m cap + per-IP cap). */
export const MAGIC_LINK_COOLDOWN_MS = 60_000;
export const MAGIC_LINK_EMAIL_LIMIT = 3;
export const MAGIC_LINK_IP_LIMIT = 15;
export const MAGIC_LINK_WINDOW_MS = 15 * 60_000;

/** AUTH-01: magic-link verify per-IP cap to block token probing. */
export const MAGIC_LINK_VERIFY_IP_LIMIT = 20;
export const MAGIC_LINK_VERIFY_WINDOW_MS = 15 * 60_000;

export type AuthRateScope = 'login' | 'register' | 'totp';

/** P2-08: a TOTP or recovery code is limited to 5 attempts per 15 minutes per IP + user. */
export const TOTP_RATE_LIMIT = 5;
export const TOTP_RATE_WINDOW_MS = AUTH_RATE_WINDOW_MS;

function normalizeIdentifier(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function retryAfterFrom(r: RateLimitResult): number {
  return Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000));
}

export function authRateKey(scope: AuthRateScope, ip: string, email: unknown): string {
  return `auth:${scope}:${ip}:${normalizeIdentifier(email)}`;
}

export type AuthRateResult = { ok: boolean; retryAfterSec: number };

/** Count one attempt for this IP + email and report whether it is allowed. */
export async function checkAuthRateLimit(
  scope: AuthRateScope,
  req: Request,
  email: unknown,
): Promise<AuthRateResult> {
  const r = await rateLimit({
    key: authRateKey(scope, clientIp(req), email),
    limit: AUTH_RATE_LIMIT,
    windowMs: AUTH_RATE_WINDOW_MS,
  });
  return { ok: r.ok, retryAfterSec: retryAfterFrom(r) };
}

/**
 * AUTH-01: read-only check before verifying a password. Blocks when either the
 * per-(email+IP) failure bucket (5 / 15m) or the per-IP failure bucket (25 / 15m)
 * is exhausted. Successful logins never increment these buckets.
 */
export async function checkPasswordLoginRateLimit(
  req: Request,
  email: unknown,
): Promise<AuthRateResult> {
  const ip = clientIp(req);
  const normEmail = normalizeIdentifier(email);
  const [byEmailIp, byIp] = await Promise.all([
    peekRateLimit({
      key: `auth:login-fail:${ip}:${normEmail}`,
      limit: LOGIN_FAILURE_EMAIL_IP_LIMIT,
      windowMs: LOGIN_FAILURE_WINDOW_MS,
    }),
    peekRateLimit({
      key: `auth:login-fail-ip:${ip}`,
      limit: LOGIN_FAILURE_IP_LIMIT,
      windowMs: LOGIN_FAILURE_WINDOW_MS,
    }),
  ]);
  if (!byEmailIp.ok || !byIp.ok) {
    const retryAfterSec = Math.max(
      !byEmailIp.ok ? retryAfterFrom(byEmailIp) : 0,
      !byIp.ok ? retryAfterFrom(byIp) : 0,
    );
    return { ok: false, retryAfterSec: Math.max(1, retryAfterSec) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/** AUTH-01: record one failed password login against both (email+IP) and IP buckets. */
export async function recordPasswordLoginFailure(req: Request, email: unknown): Promise<void> {
  const ip = clientIp(req);
  const normEmail = normalizeIdentifier(email);
  await Promise.all([
    rateLimit({
      key: `auth:login-fail:${ip}:${normEmail}`,
      limit: LOGIN_FAILURE_EMAIL_IP_LIMIT,
      windowMs: LOGIN_FAILURE_WINDOW_MS,
    }),
    rateLimit({
      key: `auth:login-fail-ip:${ip}`,
      limit: LOGIN_FAILURE_IP_LIMIT,
      windowMs: LOGIN_FAILURE_WINDOW_MS,
    }),
  ]);
}

/**
 * AUTH-01: rate limit magic-link requests. Keyed on the normalized requested
 * email regardless of whether an account exists, so limits never reveal accounts.
 * Enforces: 60s per-email cooldown, 3 per 15m per email, and 15 per 15m per IP.
 */
export async function checkMagicLinkRequestRateLimit(
  req: Request,
  email: unknown,
): Promise<AuthRateResult> {
  const ip = clientIp(req);
  const normEmail = normalizeIdentifier(email);
  const cooldownOpts = {
    key: `auth:magic-req-cooldown:${normEmail}`,
    limit: 1,
    windowMs: MAGIC_LINK_COOLDOWN_MS,
  };
  const emailOpts = {
    key: `auth:magic-req-email:${normEmail}`,
    limit: MAGIC_LINK_EMAIL_LIMIT,
    windowMs: MAGIC_LINK_WINDOW_MS,
  };
  const ipOpts = {
    key: `auth:magic-req-ip:${ip}`,
    limit: MAGIC_LINK_IP_LIMIT,
    windowMs: MAGIC_LINK_WINDOW_MS,
  };

  // Peek first so a blocked attempt does not burn quota on the other buckets.
  const [pCool, pEmail, pIp] = await Promise.all([
    normEmail
      ? peekRateLimit(cooldownOpts)
      : Promise.resolve({ ok: true, remaining: 1, resetAt: Date.now() }),
    normEmail
      ? peekRateLimit(emailOpts)
      : Promise.resolve({ ok: true, remaining: 1, resetAt: Date.now() }),
    peekRateLimit(ipOpts),
  ]);
  if (!pCool.ok || !pEmail.ok || !pIp.ok) {
    const retryAfterSec = Math.max(
      !pCool.ok ? retryAfterFrom(pCool) : 0,
      !pEmail.ok ? retryAfterFrom(pEmail) : 0,
      !pIp.ok ? retryAfterFrom(pIp) : 0,
    );
    return { ok: false, retryAfterSec: Math.max(1, retryAfterSec) };
  }

  const [rCool, rEmail, rIp] = await Promise.all([
    normEmail
      ? rateLimit(cooldownOpts)
      : Promise.resolve({ ok: true, remaining: 1, resetAt: Date.now() }),
    normEmail
      ? rateLimit(emailOpts)
      : Promise.resolve({ ok: true, remaining: 1, resetAt: Date.now() }),
    rateLimit(ipOpts),
  ]);
  if (!rCool.ok || !rEmail.ok || !rIp.ok) {
    const retryAfterSec = Math.max(
      !rCool.ok ? retryAfterFrom(rCool) : 0,
      !rEmail.ok ? retryAfterFrom(rEmail) : 0,
      !rIp.ok ? retryAfterFrom(rIp) : 0,
    );
    return { ok: false, retryAfterSec: Math.max(1, retryAfterSec) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/** AUTH-01: per-IP cap for magic-link token verification to block probing. */
export async function checkMagicLinkVerifyRateLimit(req: Request): Promise<AuthRateResult> {
  const r = await rateLimit({
    key: `auth:magic-verify-ip:${clientIp(req)}`,
    limit: MAGIC_LINK_VERIFY_IP_LIMIT,
    windowMs: MAGIC_LINK_VERIFY_WINDOW_MS,
  });
  return { ok: r.ok, retryAfterSec: retryAfterFrom(r) };
}

/** Count one TOTP or recovery-code attempt for this IP + user. */
export async function checkTotpRateLimit(req: Request, userId: string): Promise<AuthRateResult> {
  const r = await rateLimit({
    key: authRateKey('totp', clientIp(req), userId),
    limit: TOTP_RATE_LIMIT,
    windowMs: TOTP_RATE_WINDOW_MS,
  });
  return { ok: r.ok, retryAfterSec: retryAfterFrom(r) };
}
