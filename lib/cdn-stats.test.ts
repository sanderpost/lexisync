import { describe, it, expect, vi, beforeEach } from 'vitest';

const upsert = vi.fn();
const findMany = vi.fn();

vi.mock('@/lib/prisma', () => ({
  default: {
    cdnDownloadDaily: {
      upsert: (...args: unknown[]) => upsert(...args),
      findMany: (...args: unknown[]) => findMany(...args),
    },
  },
}));

import { utcDay, recordCdnHit, getCdnStats } from './cdn-stats';

describe('utcDay', () => {
  it('returns UTC midnight for a given date', () => {
    const d = utcDay(new Date('2026-07-26T15:30:00Z'));
    expect(d.toISOString()).toBe('2026-07-26T00:00:00.000Z');
  });

  it('defaults to now', () => {
    const d = utcDay();
    expect(d.getUTCHours()).toBe(0);
    expect(d.getUTCMinutes()).toBe(0);
  });
});

describe('recordCdnHit', () => {
  beforeEach(() => {
    upsert.mockReset().mockResolvedValue({});
  });

  it('upserts hit counter', async () => {
    await recordCdnHit('proj', 'production');
    expect(upsert).toHaveBeenCalledOnce();
    const arg = upsert.mock.calls[0][0];
    expect(arg.create.hits).toBe(1);
    expect(arg.update.hits).toEqual({ increment: 1 });
    expect(arg.where.projectId_version_variantSlug_day.projectId).toBe('proj');
    expect(arg.where.projectId_version_variantSlug_day.version).toBe('production');
    expect(arg.where.projectId_version_variantSlug_day.variantSlug).toBe('');
  });

  it('upserts hit counter with variantSlug', async () => {
    await recordCdnHit('proj', '2.14.0', 'tickets');
    expect(upsert).toHaveBeenCalledOnce();
    const arg = upsert.mock.calls[0][0];
    expect(arg.where.projectId_version_variantSlug_day.variantSlug).toBe('tickets');
    expect(arg.create.variantSlug).toBe('tickets');
  });
});

describe('getCdnStats', () => {
  beforeEach(() => {
    findMany.mockReset();
  });

  it('aggregates hits by version', async () => {
    findMany.mockResolvedValue([
      { version: 'production', hits: 10, day: new Date('2026-07-25T00:00:00Z') },
      { version: 'production', hits: 5, day: new Date('2026-07-26T00:00:00Z') },
      { version: 'staging', hits: 3, day: new Date('2026-07-26T00:00:00Z') },
    ]);
    const stats = await getCdnStats('proj', 14);
    expect(stats.days).toBe(14);
    expect(stats.totalHits).toBe(18);
    expect(stats.versions[0].version).toBe('production');
    expect(stats.versions[0].hits).toBe(15);
    expect(stats.versions[1].version).toBe('staging');
    expect(stats.versions[1].hits).toBe(3);
  });

  it('clamps days to at least 1', async () => {
    findMany.mockResolvedValue([]);
    const stats = await getCdnStats('proj', 0);
    expect(stats.days).toBe(0);
    expect(stats.totalHits).toBe(0);
    expect(stats.versions).toEqual([]);
  });
});
