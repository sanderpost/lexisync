/**
 * SR-03: release targeting helpers (mocked prisma, runs in CI).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  sourceRelease: { findUnique: vi.fn(), findMany: vi.fn() },
  sourceReleaseKey: { createMany: vi.fn() },
  $transaction: vi.fn(async (fn: any) => fn(db)),
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const sr = await import('./source-releases');
const { SourceReleaseError } = sr;

const t0 = new Date('2026-01-01T00:00:00Z');

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: any) => fn(db));
});

describe('optionalReleaseName', () => {
  it('treats omitted, null and blank as no release, validates otherwise', () => {
    expect(sr.optionalReleaseName(undefined)).toBeUndefined();
    expect(sr.optionalReleaseName(null)).toBeUndefined();
    expect(sr.optionalReleaseName('  ')).toBeUndefined();
    expect(sr.optionalReleaseName(' 2.15.0 ')).toBe('2.15.0');
    expect(() => sr.optionalReleaseName('latest')).toThrow(SourceReleaseError);
    expect(() => sr.optionalReleaseName(42)).toThrow(SourceReleaseError);
  });
});

describe('assertOpenRelease', () => {
  it('returns an open release', async () => {
    db.sourceRelease.findUnique.mockResolvedValue({ id: 'r1', name: '2.15.0', status: 'open' });
    expect((await sr.assertOpenRelease('p1', '2.15.0')).id).toBe('r1');
  });
  it('404 for unknown, 409 for frozen/archived, 400 for invalid', async () => {
    db.sourceRelease.findUnique.mockResolvedValueOnce(null);
    await expect(sr.assertOpenRelease('p1', 'nope')).rejects.toMatchObject({ status: 404 });
    db.sourceRelease.findUnique.mockResolvedValueOnce({ id: 'r0', status: 'frozen' });
    await expect(sr.assertOpenRelease('p1', '2.14.0')).rejects.toMatchObject({ status: 409 });
    db.sourceRelease.findUnique.mockResolvedValueOnce({ id: 'r0', status: 'archived' });
    await expect(sr.assertOpenRelease('p1', '2.13.0')).rejects.toMatchObject({ status: 409 });
    await expect(sr.assertOpenRelease('p1', 'latest')).rejects.toMatchObject({ status: 400 });
  });
});

describe('attachKeysToReleaseAndNewerOpen', () => {
  it('attaches to the target and newer open releases only', async () => {
    db.sourceRelease.findUnique.mockResolvedValue({
      id: 'r215',
      name: '2.15.0',
      status: 'open',
      createdAt: t0,
    });
    db.sourceRelease.findMany.mockResolvedValue([
      { id: 'r215', name: '2.15.0' },
      { id: 'r216', name: '2.16.0' },
    ]);
    db.sourceReleaseKey.createMany.mockResolvedValue({ count: 2 });
    const res = await sr.attachKeysToReleaseAndNewerOpen('p1', '2.15.0', ['k1', 'k2', 'k1']);
    expect(db.sourceRelease.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: 'p1', status: 'open', createdAt: { gte: t0 } },
      }),
    );
    expect(db.sourceReleaseKey.createMany).toHaveBeenCalledTimes(2);
    expect(db.sourceReleaseKey.createMany).toHaveBeenCalledWith({
      data: [
        { releaseId: 'r216', keyId: 'k1' },
        { releaseId: 'r216', keyId: 'k2' },
      ],
      skipDuplicates: true,
    });
    expect(res).toEqual({
      release: '2.15.0',
      releases: ['2.15.0', '2.16.0'],
      keyCount: 2,
      added: 4,
    });
  });

  it('handles empty keyIds after validating the target is open', async () => {
    db.sourceRelease.findUnique.mockResolvedValue({
      id: 'r215',
      name: '2.15.0',
      status: 'open',
      createdAt: t0,
    });
    db.sourceRelease.findMany.mockResolvedValue([{ id: 'r215', name: '2.15.0' }]);
    const res = await sr.attachKeysToReleaseAndNewerOpen('p1', '2.15.0', []);
    expect(res.added).toBe(0);
    expect(db.sourceReleaseKey.createMany).not.toHaveBeenCalled();
  });

  it('rejects frozen targets and unknown releases without writing', async () => {
    db.sourceRelease.findUnique.mockResolvedValueOnce({ id: 'r', status: 'frozen' });
    await expect(sr.attachKeysToReleaseAndNewerOpen('p1', '2.14.0', ['k1'])).rejects.toMatchObject({
      status: 409,
    });
    db.sourceRelease.findUnique.mockResolvedValueOnce(null);
    await expect(sr.attachKeysToReleaseAndNewerOpen('p1', 'x', ['k1'])).rejects.toMatchObject({
      status: 404,
    });
    expect(db.sourceReleaseKey.createMany).not.toHaveBeenCalled();
  });
});
