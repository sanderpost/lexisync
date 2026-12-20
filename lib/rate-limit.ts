/**
 * Rate limiter with a pluggable store (P1-07 / AUTH-01).
 *
 * - `RATE_LIMIT_STORE=memory` (default): counters in this process. Fine for a
 *   single replica; with several replicas each one counts separately.
 * - `RATE_LIMIT_STORE=postgres`: counters in the `RateLimitBucket` table, so a
 *   limit applies across all replicas. If the database call fails, the request
 *   is counted in memory instead (and the error is logged).
 *
 * `rateLimit` and `peekRateLimit` are async; callers must `await` them.
 */
import { rateLimitStoreKind } from '@/lib/replica-store';

type Bucket = { count: number; resetAt: number };

export type RateLimitOptions = { key: string; limit: number; windowMs: number };
export type RateLimitResult = { ok: boolean; remaining: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/** Prevent unbounded Map growth on long-lived isolates */
let MAX_KEYS = 20_000;

/** @internal test-only */
export function __setMaxKeysForTests(n: number) {
  MAX_KEYS = n;
}

/** @internal test-only */
export function __resetRateLimitForTests() {
  buckets.clear();
  lastCleanup = 0;
  MAX_KEYS = 20_000;
}

/** Read-only check in this process: true while count < limit. */
export function peekRateLimitMemory(opts: RateLimitOptions, now = Date.now()): RateLimitResult {
  const b = buckets.get(opts.key);
  if (!b || b.resetAt <= now) {
    return { ok: true, remaining: opts.limit, resetAt: now + opts.windowMs };
  }
  return {
    ok: b.count < opts.limit,
    remaining: Math.max(0, opts.limit - b.count),
    resetAt: b.resetAt,
  };
}

/** Count one hit in this process (fixed window). */
export function rateLimitMemory(opts: RateLimitOptions, now = Date.now()): RateLimitResult {
  if (buckets.size > MAX_KEYS) {
    // drop expired
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > MAX_KEYS) buckets.clear();
  }

  let b = buckets.get(opts.key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + opts.windowMs };
    buckets.set(opts.key, b);
  }
  b.count += 1;
  const remaining = Math.max(0, opts.limit - b.count);
  return { ok: b.count <= opts.limit, remaining, resetAt: b.resetAt };
}

let lastCleanup = 0;

/** Read-only check in Postgres: true while count < limit. */
export async function peekRateLimitPostgres(
  opts: RateLimitOptions,
  now = Date.now(),
): Promise<RateLimitResult> {
  const { default: prisma } = await import('@/lib/prisma');
  const row = await prisma.rateLimitBucket.findUnique({ where: { key: opts.key } });
  if (!row || row.resetAt.getTime() <= now) {
    return { ok: true, remaining: opts.limit, resetAt: now + opts.windowMs };
  }
  const count = Number(row.count);
  return {
    ok: count < opts.limit,
    remaining: Math.max(0, opts.limit - count),
    resetAt: row.resetAt.getTime(),
  };
}

/** Count one hit in Postgres (atomic upsert; fixed window). */
export async function rateLimitPostgres(
  opts: RateLimitOptions,
  now = Date.now(),
): Promise<RateLimitResult> {
  const { default: prisma } = await import('@/lib/prisma');
  const nowDate = new Date(now);
  const reset = new Date(now + opts.windowMs);
  const rows = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
    VALUES (${opts.key}, 1, ${reset})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${nowDate} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${nowDate} THEN ${reset} ELSE "RateLimitBucket"."resetAt" END
    RETURNING "count", "resetAt"`;
  if (now - lastCleanup > 10 * 60_000) {
    lastCleanup = now;
    void prisma.rateLimitBucket
      .deleteMany({ where: { resetAt: { lt: new Date(now - 24 * 3_600_000) } } })
      .catch(() => undefined);
  }
  const count = Number(rows[0].count);
  return {
    ok: count <= opts.limit,
    remaining: Math.max(0, opts.limit - count),
    resetAt: new Date(rows[0].resetAt).getTime(),
  };
}

/** Read-only check: whether this key still has quota left (does not increment). */
export async function peekRateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  if (rateLimitStoreKind() === 'postgres') {
    try {
      return await peekRateLimitPostgres(opts);
    } catch (e) {
      console.error(
        '[rate-limit] postgres peek failed, checking memory',
        e instanceof Error ? e.message : e,
      );
    }
  }
  return peekRateLimitMemory(opts);
}

/** The shared limiter: memory or postgres, depending on RATE_LIMIT_STORE. */
export async function rateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  if (rateLimitStoreKind() === 'postgres') {
    try {
      return await rateLimitPostgres(opts);
    } catch (e) {
      console.error(
        '[rate-limit] postgres store failed, counting in memory',
        e instanceof Error ? e.message : e,
      );
    }
  }
  return rateLimitMemory(opts);
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-fA-F:]{2,45}$/;

/** Normalize and validate an IP literal from proxy headers; returns null if invalid. */
export function normalizeClientIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s || s.length > 64) return null;
  // Strip IPv6 brackets and optional port: [::1]:1234 -> ::1
  if (s.startsWith('[')) {
    const close = s.indexOf(']');
    if (close === -1) return null;
    s = s.slice(1, close);
  } else if (s.includes('.') && s.includes(':') && !s.startsWith('::ffff:')) {
    // IPv4 with port: 1.2.3.4:5678 -> 1.2.3.4
    s = s.slice(0, s.lastIndexOf(':'));
  }
  if (s.toLowerCase().startsWith('::ffff:')) {
    s = s.slice(7);
  }
  const v4 = IPV4_RE.exec(s);
  if (v4) {
    for (let i = 1; i <= 4; i++) {
      if (Number(v4[i]) > 255) return null;
    }
    return s;
  }
  if (s.includes(':') && IPV6_RE.test(s)) {
    return s.toLowerCase();
  }
  return null;
}

function trustedProxyHops(): number {
  const raw = Number.parseInt(process.env.TRUSTED_PROXY_HOPS || '1', 10);
  return Number.isInteger(raw) && raw >= 1 && raw <= 10 ? raw : 1;
}

/**
 * Safe client IP extraction behind a reverse proxy (nginx).
 *
 * - Prefers `x-real-ip` (overwritten by nginx with `$remote_addr`).
 * - Falls back to `x-forwarded-for`, selecting the rightmost untrusted hop
 *   (`ips[ips.length - TRUSTED_PROXY_HOPS]`, default 1) so client-prepended
 *   spoofed entries cannot bypass rate limits.
 * - Rejects malformed header values.
 */
export function clientIp(req: Request): string {
  const realIp = normalizeClientIp(req.headers.get('x-real-ip'));
  if (realIp) return realIp;

  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const ips = xff
      .split(',')
      .map((part) => normalizeClientIp(part))
      .filter((ip): ip is string => Boolean(ip));
    if (ips.length > 0) {
      const hops = trustedProxyHops();
      return ips[Math.max(0, ips.length - hops)];
    }
  }

  return 'unknown';
}
