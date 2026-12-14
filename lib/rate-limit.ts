/**
 * Rate limiter with a pluggable store (P1-07).
 *
 * - `RATE_LIMIT_STORE=memory` (default): counters in this process. Fine for a
 *   single replica; with several replicas each one counts separately.
 * - `RATE_LIMIT_STORE=postgres`: counters in the `RateLimitBucket` table, so a
 *   limit applies across all replicas. If the database call fails, the request
 *   is counted in memory instead (and the error is logged).
 *
 * `rateLimit` is async; callers must `await` it. It is the shared limiter for
 * all limits, including the login/registration limits (P1-09).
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

export function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}
