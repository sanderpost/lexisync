import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock: any = {
  sourceRelease: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  },
  publicationManifest: {
    findMany: vi.fn(),
  },
  sourceReleasePin: {
    count: vi.fn(),
    findMany: vi.fn(),
  },
};

vi.mock('@/lib/prisma', () => ({ default: prismaMock }));

const { listReleases, listReleasePins, SourceReleaseError } = await import('@/lib/source-releases');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SR-07 service helpers (listReleases latestPublishedAt & listReleasePins)', () => {
  it('listReleases attaches latestPublishedAt from published manifests by releaseId or version', async () => {
    const t1 = new Date('2026-12-20T10:00:00.000Z');
    const t2 = new Date('2026-12-22T15:30:00.000Z');
    const t3 = new Date('2026-12-21T08:00:00.000Z');

    prismaMock.sourceRelease.findMany.mockResolvedValue([{ id: 'r2' }, { id: 'r1' }, { id: 'r0' }]);
    prismaMock.sourceRelease.findUniqueOrThrow.mockImplementation(({ where }: any) => {
      const map: Record<string, any> = {
        r2: {
          id: 'r2',
          name: '2.15.0',
          status: 'open',
          frozenAt: null,
          basedOn: { id: 'r1', name: '2.14.0' },
          createdBy: 'dashboard',
          createdAt: t2,
          updatedAt: t2,
          _count: { keys: 12, pins: 0 },
        },
        r1: {
          id: 'r1',
          name: '2.14.0',
          status: 'frozen',
          frozenAt: t2,
          basedOn: null,
          createdBy: 'cli',
          createdAt: t1,
          updatedAt: t2,
          _count: { keys: 10, pins: 20 },
        },
        r0: {
          id: 'r0',
          name: '2.13.0',
          status: 'archived',
          frozenAt: t1,
          basedOn: null,
          createdBy: 'api',
          createdAt: t1,
          updatedAt: t1,
          _count: { keys: 8, pins: 16 },
        },
      };
      return Promise.resolve(map[where.id]);
    });
    prismaMock.publicationManifest.findMany.mockResolvedValue([
      { releaseId: 'r1', version: '2.14.0', publishedAt: t2, createdAt: t2 },
      { releaseId: 'r1', version: '2.14.0', publishedAt: t1, createdAt: t1 },
      { releaseId: null, version: '2.13.0', publishedAt: null, createdAt: t3 },
    ]);

    const res = await listReleases('p1');
    expect(res).toHaveLength(3);
    expect(res[0].latestPublishedAt).toBeNull();
    expect(res[1].latestPublishedAt).toBe(t2.toISOString());
    expect(res[2].latestPublishedAt).toBe(t3.toISOString());
  });

  it('listReleasePins filters by search and languageCode, clamps limit/offset, and formats rows', async () => {
    prismaMock.sourceRelease.findUnique.mockResolvedValue({
      id: 'r1',
      name: '2.14.0',
      status: 'frozen',
    });
    prismaMock.sourceReleasePin.count.mockResolvedValue(1);
    prismaMock.sourceReleasePin.findMany.mockResolvedValue([
      {
        keyId: 'k1',
        languageCode: 'nl',
        value: 'Welkom',
        translationRevisionId: 'rev1',
        updatedAt: new Date('2026-12-23T12:00:00.000Z'),
        key: { identifier: 'hero.title', namespace: { name: 'common' } },
      },
    ]);

    const out = await listReleasePins('p1', '2.14.0', {
      search: ' hero ',
      languageCode: ' nl ',
      limit: 500,
      offset: -5,
    });

    expect(out.limit).toBe(200);
    expect(out.offset).toBe(0);
    expect(out.total).toBe(1);
    expect(out.pins).toEqual([
      {
        keyId: 'k1',
        namespace: 'common',
        identifier: 'hero.title',
        languageCode: 'nl',
        value: 'Welkom',
        translationRevisionId: 'rev1',
        updatedAt: '2026-12-23T12:00:00.000Z',
      },
    ]);

    const callArgs = prismaMock.sourceReleasePin.findMany.mock.calls[0][0];
    expect(callArgs.take).toBe(200);
    expect(callArgs.skip).toBe(0);
    expect(callArgs.where).toEqual({
      releaseId: 'r1',
      languageCode: 'nl',
      OR: [
        { value: { contains: 'hero', mode: 'insensitive' } },
        { key: { identifier: { contains: 'hero', mode: 'insensitive' } } },
        { key: { namespace: { name: { contains: 'hero', mode: 'insensitive' } } } },
      ],
    });
  });

  it('listReleasePins throws 404 when release does not exist', async () => {
    prismaMock.sourceRelease.findUnique.mockResolvedValue(null);
    await expect(listReleasePins('p1', '9.9.9')).rejects.toThrow(SourceReleaseError);
  });
});
