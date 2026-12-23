/**
 * SR-03: attachKeysToReleaseAndNewerOpen on a real Postgres (opt-in). Run with
 * LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database (the same URL must be in
 * POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('SR-03 release targeting on Postgres', () => {
  const tag = 'sr03-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let sr: typeof import('./source-releases');
  let orgId = '';
  let projectId = '';
  const keyIds: Record<string, string> = {};
  const rel: Record<string, string> = {};

  beforeAll(async () => {
    prisma = (await import('@/lib/prisma')).default;
    sr = await import('./source-releases');
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    orgId = org.id;
    const project = await prisma.project.create({ data: { name: tag, organizationId: orgId } });
    projectId = project.id;
    const ns = await prisma.namespace.create({ data: { projectId, name: 'common' } });
    for (const identifier of ['a', 'b', 'new1']) {
      const k = await prisma.key.create({ data: { namespaceId: ns.id, identifier } });
      keyIds[identifier] = k.id;
    }
    const base = Date.now();
    const mk = async (name: string, status: string, offsetMin: number) => {
      const r = await prisma.sourceRelease.create({
        data: { projectId, name, status, createdAt: new Date(base + offsetMin * 60_000) },
      });
      rel[name] = r.id;
    };
    await mk('2.14.0', 'frozen', 0);
    await mk('2.15.0', 'open', 10);
    await mk('2.15.1-archived', 'archived', 15);
    await mk('2.16.0', 'open', 20);
    // 2.14.0 already contains "a".
    await prisma.sourceReleaseKey.create({ data: { releaseId: rel['2.14.0'], keyId: keyIds.a } });
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  const keysOf = async (name: string) =>
    (
      await prisma.sourceReleaseKey.findMany({
        where: { releaseId: rel[name] },
        select: { keyId: true },
      })
    )
      .map((k) => k.keyId)
      .sort();

  it('attaches to the open target and newer open releases, never frozen/archived', async () => {
    const res = await sr.attachKeysToReleaseAndNewerOpen(projectId, '2.15.0', [
      keyIds.new1,
      keyIds.a,
    ]);
    expect(res.releases).toEqual(['2.15.0', '2.16.0']);
    expect(await keysOf('2.15.0')).toEqual([keyIds.a, keyIds.new1].sort());
    expect(await keysOf('2.16.0')).toEqual([keyIds.a, keyIds.new1].sort());
    expect(await keysOf('2.14.0')).toEqual([keyIds.a]);
    expect(await keysOf('2.15.1-archived')).toEqual([]);

    // Idempotent.
    const again = await sr.attachKeysToReleaseAndNewerOpen(projectId, '2.15.0', [keyIds.new1]);
    expect(again.added).toBe(0);
  });

  it('a newer open target does not add keys to older open releases', async () => {
    await sr.attachKeysToReleaseAndNewerOpen(projectId, '2.16.0', [keyIds.b]);
    expect(await keysOf('2.16.0')).toContain(keyIds.b);
    expect(await keysOf('2.15.0')).not.toContain(keyIds.b);
  });

  it('rejects frozen/archived (409), unknown (404) and invalid (400) releases', async () => {
    const status = async (p: Promise<unknown>) => {
      try {
        await p;
        return 0;
      } catch (e) {
        return e instanceof sr.SourceReleaseError ? e.status : -1;
      }
    };
    expect(await status(sr.assertOpenRelease(projectId, '2.14.0'))).toBe(409);
    expect(await status(sr.assertOpenRelease(projectId, '2.15.1-archived'))).toBe(409);
    expect(await status(sr.assertOpenRelease(projectId, 'ghost'))).toBe(404);
    expect(await status(sr.assertOpenRelease(projectId, 'latest'))).toBe(400);
    expect(await status(sr.attachKeysToReleaseAndNewerOpen(projectId, '2.14.0', [keyIds.b]))).toBe(
      409,
    );
    expect(await keysOf('2.14.0')).toEqual([keyIds.a]);
    expect((await sr.assertOpenRelease(projectId, '2.15.0')).name).toBe('2.15.0');
    // Empty keyIds still validates the target.
    expect((await sr.attachKeysToReleaseAndNewerOpen(projectId, '2.16.0', [])).added).toBe(0);
    expect(await status(sr.attachKeysToReleaseAndNewerOpen(projectId, '2.14.0', []))).toBe(409);
  });
});
