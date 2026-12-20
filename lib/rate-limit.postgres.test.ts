import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queryRaw = vi.fn();
const deleteMany = vi.fn();
const findUnique = vi.fn();
vi.mock('@/lib/prisma', () => ({
  default: {
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
    rateLimitBucket: {
      deleteMany: (...a: unknown[]) => deleteMany(...a),
      findUnique: (...a: unknown[]) => findUnique(...a),
    },
  },
}));

const { rateLimit, rateLimitPostgres, peekRateLimit, __resetRateLimitForTests } =
  await import('./rate-limit');

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  deleteMany.mockResolvedValue({ count: 0 });
  process.env.RATE_LIMIT_STORE = 'postgres';
});
afterEach(() => {
  delete process.env.RATE_LIMIT_STORE;
});

describe('postgres rate limit store (P1-07)', () => {
  it('counts in the database and applies the limit', async () => {
    const resetAt = new Date(Date.now() + 60_000);
    queryRaw.mockResolvedValueOnce([{ count: 1, resetAt }]);
    expect(await rateLimit({ key: 'k', limit: 2, windowMs: 60_000 })).toEqual({
      ok: true,
      remaining: 1,
      resetAt: resetAt.getTime(),
    });
    queryRaw.mockResolvedValueOnce([{ count: 3, resetAt }]);
    expect(await rateLimit({ key: 'k', limit: 2, windowMs: 60_000 })).toMatchObject({
      ok: false,
      remaining: 0,
    });
  });

  it('cleans up old buckets now and then, ignoring cleanup errors', async () => {
    const resetAt = new Date();
    queryRaw.mockResolvedValue([{ count: 1, resetAt }]);
    deleteMany.mockRejectedValueOnce(new Error('x'));
    const now = Date.now();
    await rateLimitPostgres({ key: 'k', limit: 2, windowMs: 60_000 }, now);
    // Within 10 minutes: no second cleanup.
    await rateLimitPostgres({ key: 'k', limit: 2, windowMs: 60_000 }, now + 60_000);
    await vi.waitFor(() => expect(deleteMany).toHaveBeenCalledTimes(1));
  });

  it('falls back to memory when the database fails', async () => {
    queryRaw.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await rateLimit({ key: 'fb', limit: 1, windowMs: 60_000 })).ok).toBe(true);
    expect((await rateLimit({ key: 'fb', limit: 1, windowMs: 60_000 })).ok).toBe(false);
    queryRaw.mockRejectedValue('weird');
    await rateLimit({ key: 'fb2', limit: 1, windowMs: 60_000 });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('peeks in the database and falls back to memory on failure', async () => {
    findUnique.mockResolvedValueOnce(null);
    expect((await peekRateLimit({ key: 'pk', limit: 2, windowMs: 60_000 })).ok).toBe(true);

    findUnique.mockResolvedValueOnce({ count: 5, resetAt: new Date(Date.now() - 1000) });
    expect((await peekRateLimit({ key: 'pk', limit: 2, windowMs: 60_000 })).ok).toBe(true);

    findUnique.mockResolvedValueOnce({ count: 2, resetAt: new Date(Date.now() + 60_000) });
    expect((await peekRateLimit({ key: 'pk', limit: 2, windowMs: 60_000 })).ok).toBe(false);

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    findUnique.mockRejectedValueOnce(new Error('db down'));
    expect((await peekRateLimit({ key: 'pk-err', limit: 2, windowMs: 60_000 })).ok).toBe(true);
    findUnique.mockRejectedValueOnce('non-error');
    expect((await peekRateLimit({ key: 'pk-err2', limit: 2, windowMs: 60_000 })).ok).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('uses memory when RATE_LIMIT_STORE is unset', async () => {
    delete process.env.RATE_LIMIT_STORE;
    expect((await rateLimit({ key: 'mem', limit: 1, windowMs: 60_000 })).ok).toBe(true);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
