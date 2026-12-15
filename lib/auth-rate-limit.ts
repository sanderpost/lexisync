/**
 * P1-09: login and registration are limited to 10 attempts per 15 minutes
 * per client IP + email address. Counted by the shared limiter
 * (lib/rate-limit.ts): in memory by default, or in Postgres when
 * RATE_LIMIT_STORE=postgres, so the limit holds across replicas (P1-07).
 */
import { clientIp, rateLimit } from '@/lib/rate-limit';

export const AUTH_RATE_LIMIT = 10;
export const AUTH_RATE_WINDOW_MS = 15 * 60_000;

export type AuthRateScope = 'login' | 'register' | 'totp';

/** P2-08: a TOTP or recovery code is limited to 5 attempts per 15 minutes per IP + user. */
export const TOTP_RATE_LIMIT = 5;
export const TOTP_RATE_WINDOW_MS = AUTH_RATE_WINDOW_MS;

export function authRateKey(scope: AuthRateScope, ip: string, email: unknown): string {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return `auth:${scope}:${ip}:${normalized}`;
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
  return { ok: r.ok, retryAfterSec: Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000)) };
}

/** Count one TOTP or recovery-code attempt for this IP + user. */
export async function checkTotpRateLimit(req: Request, userId: string): Promise<AuthRateResult> {
  const r = await rateLimit({
    key: authRateKey('totp', clientIp(req), userId),
    limit: TOTP_RATE_LIMIT,
    windowMs: TOTP_RATE_WINDOW_MS,
  });
  return { ok: r.ok, retryAfterSec: Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000)) };
}
