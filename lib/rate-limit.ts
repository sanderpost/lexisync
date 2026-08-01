/**
 * Best-effort in-memory rate limiter for serverless.
 * Not perfect across isolates — still raises the cost of casual abuse.
 * For hard multi-region limits, add Upstash Redis later.
 */

type Bucket = { count: number; resetAt: number };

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
  MAX_KEYS = 20_000;
}

export function rateLimit(opts: { key: string; limit: number; windowMs: number }): {
  ok: boolean;
  remaining: number;
  resetAt: number;
} {
  const now = Date.now();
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

export function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}
