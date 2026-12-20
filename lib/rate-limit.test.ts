import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  rateLimit,
  peekRateLimit,
  clientIp,
  normalizeClientIp,
  __resetRateLimitForTests,
  __setMaxKeysForTests,
} from './rate-limit';

describe('rateLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    __resetRateLimitForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    __resetRateLimitForTests();
  });

  it('allows up to limit then rejects', async () => {
    const key = 'test-a';
    const a = await rateLimit({ key, limit: 2, windowMs: 60_000 });
    expect(a.ok).toBe(true);
    expect(a.remaining).toBe(1);

    const b = await rateLimit({ key, limit: 2, windowMs: 60_000 });
    expect(b.ok).toBe(true);
    expect(b.remaining).toBe(0);

    const c = await rateLimit({ key, limit: 2, windowMs: 60_000 });
    expect(c.ok).toBe(false);
    expect(c.remaining).toBe(0);
  });

  it('resets after window', async () => {
    const key = 'reset-a';
    await rateLimit({ key, limit: 1, windowMs: 1000 });
    expect((await rateLimit({ key, limit: 1, windowMs: 1000 })).ok).toBe(false);

    vi.advanceTimersByTime(1001);
    expect((await rateLimit({ key, limit: 1, windowMs: 1000 })).ok).toBe(true);
  });

  it('evicts expired keys when over MAX_KEYS', async () => {
    // Check runs BEFORE insert, so size must already exceed MAX.
    __setMaxKeysForTests(0);
    await rateLimit({ key: 'k1', limit: 5, windowMs: 1000 }); // size becomes 1
    vi.advanceTimersByTime(1001); // expire k1
    // size=1 > MAX=0 → prune deletes expired k1 → size 0
    const r = await rateLimit({ key: 'k2', limit: 5, windowMs: 60_000 });
    expect(r.ok).toBe(true);
  });

  it('clears all keys when still over MAX_KEYS after prune', async () => {
    __setMaxKeysForTests(0);
    await rateLimit({ key: 'alive1', limit: 5, windowMs: 60_000 }); // size=1, still live
    // size=1 > 0 → prune keeps alive1 → still > 0 → clear → then add alive2
    const r = await rateLimit({ key: 'alive2', limit: 5, windowMs: 60_000 });
    expect(r.ok).toBe(true);
  });
});

describe('clientIp (safe reverse-proxy extraction)', () => {
  it('prefers x-real-ip set by nginx over spoofable x-forwarded-for', () => {
    const req = new Request('https://x', {
      headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8', 'x-real-ip': '9.9.9.9' },
    });
    expect(clientIp(req)).toBe('9.9.9.9');
  });

  it('uses rightmost x-forwarded-for hop by default to defeat client spoofing', () => {
    const req = new Request('https://x', {
      headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.42' },
    });
    expect(clientIp(req)).toBe('198.51.100.42');
  });

  it('normalizes IPv4-mapped IPv6 and rejects malformed headers', () => {
    const mapped = new Request('https://x', { headers: { 'x-real-ip': '::ffff:203.0.113.5' } });
    expect(clientIp(mapped)).toBe('203.0.113.5');
    const garbage = new Request('https://x', {
      headers: { 'x-real-ip': 'not-an-ip', 'x-forwarded-for': 'bad, 999.999.999.999' },
    });
    expect(clientIp(garbage)).toBe('unknown');
    expect(clientIp(new Request('https://x'))).toBe('unknown');
  });
});

describe('peekRateLimit & normalizeClientIp edge cases', () => {
  beforeEach(() => {
    __resetRateLimitForTests();
  });
  afterEach(() => {
    delete process.env.TRUSTED_PROXY_HOPS;
  });

  it('peeks memory bucket without incrementing', async () => {
    expect((await peekRateLimit({ key: 'p1', limit: 1, windowMs: 60_000 })).ok).toBe(true);
    await rateLimit({ key: 'p1', limit: 1, windowMs: 60_000 });
    expect((await peekRateLimit({ key: 'p1', limit: 1, windowMs: 60_000 })).ok).toBe(false);
  });

  it('normalizes bracketed IPv6, IPv4:port, plain IPv6, and rejects invalid/long values', () => {
    expect(normalizeClientIp(null)).toBeNull();
    expect(normalizeClientIp('')).toBeNull();
    expect(normalizeClientIp('a'.repeat(70))).toBeNull();
    expect(normalizeClientIp('[::1]:8443')).toBe('::1');
    expect(normalizeClientIp('[::1')).toBeNull();
    expect(normalizeClientIp('1.2.3.4:5678')).toBe('1.2.3.4');
    expect(normalizeClientIp('2001:DB8::1')).toBe('2001:db8::1');
  });

  it('respects TRUSTED_PROXY_HOPS and ignores invalid values', () => {
    process.env.TRUSTED_PROXY_HOPS = '2';
    const req = new Request('https://x', {
      headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3' },
    });
    expect(clientIp(req)).toBe('2.2.2.2');
    process.env.TRUSTED_PROXY_HOPS = 'bad';
    expect(clientIp(req)).toBe('3.3.3.3');
  });
});
