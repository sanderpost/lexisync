/**
 * P1-09: login and registration are limited to 10 attempts per 15 minutes
 * per client IP + email address. In-memory (see lib/rate-limit.ts); P1-07
 * adds a shared store for multi-replica deployments.
 */
import { clientIp, rateLimit } from '@/lib/rate-limit';

export const AUTH_RATE_LIMIT = 10;
export const AUTH_RATE_WINDOW_MS = 15 * 60_000;

export type AuthRateScope = 'login' | 'register';

export function authRateKey(scope: AuthRateScope, ip: string, email: unknown): string {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return `auth:${scope}:${ip}:${normalized}`;
}

export type AuthRateResult = { ok: boolean; retryAfterSec: number };

/** Count one attempt for this IP + email and report whether it is allowed. */
export function checkAuthRateLimit(
  scope: AuthRateScope,
  req: Request,
  email: unknown,
): AuthRateResult {
  const r = rateLimit({
    key: authRateKey(scope, clientIp(req), email),
    limit: AUTH_RATE_LIMIT,
    windowMs: AUTH_RATE_WINDOW_MS,
  });
  return { ok: r.ok, retryAfterSec: Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000)) };
}
