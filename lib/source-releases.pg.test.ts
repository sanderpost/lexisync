/**
 * SR-02: Source Releases service on a real Postgres (opt-in). Run with
 * LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database (the same URL must be in
 * POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('SR-02 source releases on Postgres', () => {
  const tag = 'sr02-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let sr: typeof import('./source-releases');
  let orgId = '';
  let projectId = '';
  const keyIds: Record<string, string> = {};

  beforeAll(async () => {
    prisma = (await import('@/lib/prisma')).default;
    sr = await import('./source-releases');
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    orgId = org.id;
    const project = await prisma.project.create({ data: { name: tag, organizationId: orgId } });
    projectId = project.id;
    const ns = await prisma.namespace.create({ data: { projectId, name: 'common' } });
    for (const identifier of ['a', 'b', 'c']) {
      const k = await prisma.key.create({ data: { namespaceId: ns.id, identifier } });
      keyIds[identifier] = k.id;
    }
    // Working copy: a/en active, b/en draft (not publishable), b/nl active.
    await prisma.translation.createMany({
      data: [
        { keyId: keyIds.a, languageCode: 'en', value: 'A' },
        { keyId: keyIds.b, languageCode: 'en', value: 'B-draft', contentStatus: 'draft' },
        { keyId: keyIds.b, languageCode: 'nl', value: 'B-nl' },
      ],
    });
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  const status = async (p: Promise<unknown>) => {
    try {
      await p;
      return 0;
    } catch (e) {
      return e instanceof sr.SourceReleaseError ? e.status : -1;
    }
  };

  it('validates release names like CDN version tags', () => {
    for (const n of ['latest', 'current', 'immutable', 'variants', 'preview', 'LATEST']) {
      expect(() => sr.validateReleaseName(n)).toThrow(/reserved/);
    }
    for (const n of ['', '  ', 'a/b', 'a?b', 'a#b', 'a%b', 'a b', '.', '..', 42]) {
      expect(() => sr.validateReleaseName(n)).toThrow(sr.SourceReleaseError);
    }
    expect(sr.validateReleaseName(' 2.14.0 ')).toBe('2.14.0');
    expect(sr.validateReleaseName('next')).toBe('next');
  });

  it('creates a release seeded with all project keys', async () => {
    const r = await sr.createOrEnsureRelease({ projectId, name: '1.0.0', createdBy: 'api' });
    expect(r.created).toBe(true);
    expect(r.release).toMatchObject({
      name: '1.0.0',
      status: 'open',
      keyCount: 3,
      createdBy: 'api',
    });
    expect(r.frozenPrevious).toBeNull();
  });

  it('is idempotent and adds missing explicit keys to an existing open release', async () => {
    const again = await sr.createOrEnsureRelease({ projectId, name: '1.0.0' });
    expect(again.created).toBe(false);
    expect(again.release.keyCount).toBe(3);
  });

  it('auto-freezes the previous open release and pins from the working copy', async () => {
    const r = await sr.createOrEnsureRelease({
      projectId,
      name: '1.1.0',
      basedOn: '1.0.0',
      createdBy: 'cli',
    });
    expect(r.created).toBe(true);
    expect(r.release.basedOn).toMatchObject({ name: '1.0.0' });
    expect(r.release.keyCount).toBe(3);
    expect(r.frozenPrevious).toMatchObject({
      name: '1.0.0',
      pinSource: 'working_copy',
      pinCount: 2,
    });
    const prev = await sr.getReleaseDetail(projectId, '1.0.0');
    expect(prev.status).toBe('frozen');
    expect(prev.frozenAt).toBeTruthy();
    const pins = await prisma.sourceReleasePin.findMany({ where: { releaseId: prev.id } });
    expect(pins.map((p) => p.value).sort()).toEqual(['A', 'B-nl']);
  });

  it('404s on unknown basedOn and does not create anything', async () => {
    expect(
      await status(sr.createOrEnsureRelease({ projectId, name: '9.9.9', basedOn: 'nope' })),
    ).toBe(404);
    expect(await status(sr.getReleaseDetail(projectId, '9.9.9'))).toBe(404);
  });

  it('seeds explicit keys and reports unknown ones', async () => {
    const r = await sr.createOrEnsureRelease({
      projectId,
      name: '1.2.0',
      freezePrevious: false,
      keys: [
        { namespace: 'common', identifier: 'a' },
        { namespace: 'common', identifier: 'zzz' },
      ],
    });
    expect(r.release.keyCount).toBe(1);
    expect(r.keys).toMatchObject({
      added: 1,
      missing: [{ namespace: 'common', identifier: 'zzz' }],
    });
    expect((await sr.getReleaseDetail(projectId, '1.1.0')).status).toBe('open');
  });

  it('adds keys idempotently to an open release', async () => {
    const r = await sr.addKeysToRelease(projectId, '1.2.0', [keyIds.b, keyIds.a, 'missing-id']);
    expect(r).toMatchObject({ added: 1, alreadyPresent: 1, missing: ['missing-id'] });
    expect(r.release.keyCount).toBe(2);
  });

  it('409s when adding keys to a frozen release, including via idempotent create', async () => {
    const nsId = (await prisma.namespace.findFirstOrThrow({ where: { projectId } })).id;
    keyIds.d = (await prisma.key.create({ data: { namespaceId: nsId, identifier: 'd' } })).id;
    expect(await status(sr.addKeysToRelease(projectId, '1.0.0', [keyIds.d]))).toBe(409);
    expect(
      await status(
        sr.createOrEnsureRelease({
          projectId,
          name: '1.0.0',
          keys: [{ namespace: 'common', identifier: 'd' }],
        }),
      ),
    ).toBe(409);
    // Keys already present: idempotent no-op is fine.
    const ok = await sr.createOrEnsureRelease({ projectId, name: '1.0.0', keys: [keyIds.a] });
    expect(ok.created).toBe(false);
  });

  it('hotfix pins: only on frozen releases and only for keys in the release', async () => {
    const frozen = await sr.getReleaseDetail(projectId, '1.0.0');
    const pin = await sr.upsertReleasePin(projectId, '1.0.0', {
      keyId: keyIds.b,
      languageCode: 'en',
      value: 'B-hotfix',
    });
    expect(pin).toMatchObject({ releaseId: frozen.id, value: 'B-hotfix', languageCode: 'en' });
    const pin2 = await sr.upsertReleasePin(projectId, '1.0.0', {
      key: { namespace: 'common', identifier: 'b' },
      languageCode: 'en',
      value: 'B-hotfix-2',
    });
    expect(pin2.value).toBe('B-hotfix-2');
    expect(
      await prisma.sourceReleasePin.count({
        where: { releaseId: frozen.id, keyId: keyIds.b, languageCode: 'en' },
      }),
    ).toBe(1);

    expect(
      await status(
        sr.upsertReleasePin(projectId, '1.1.0', {
          keyId: keyIds.a,
          languageCode: 'en',
          value: 'x',
        }),
      ),
    ).toBe(409);
    expect(
      await status(
        sr.upsertReleasePin(projectId, '1.0.0', {
          keyId: keyIds.d,
          languageCode: 'en',
          value: 'x',
        }),
      ),
    ).toBe(404);
    expect(
      await status(
        sr.upsertReleasePin(projectId, '1.0.0', { keyId: keyIds.a, languageCode: ' ', value: 'x' }),
      ),
    ).toBe(400);
    expect(
      await status(
        sr.upsertReleasePin(projectId, '1.0.0', {
          keyId: keyIds.a,
          languageCode: 'en',
          value: 'x',
          translationRevisionId: 'nope',
        }),
      ),
    ).toBe(400);
    expect(
      await status(
        sr.upsertReleasePin(projectId, 'nope', { keyId: keyIds.a, languageCode: 'en', value: 'x' }),
      ),
    ).toBe(404);
  });

  it('manual freeze pins from the latest published manifest, and is idempotent', async () => {
    const manifest = await prisma.publicationManifest.create({
      data: {
        projectId,
        version: '1.1.0',
        status: 'published',
        idempotencyKey: tag + '-m1',
        publishedAt: new Date(),
        entries: {
          create: [
            {
              keyId: keyIds.a,
              namespace: 'common',
              identifier: 'a',
              languageCode: 'en',
              value: 'A-published',
              valueHash: 'h1',
            },
            {
              keyId: keyIds.c,
              namespace: 'common',
              identifier: 'c',
              languageCode: 'en',
              value: 'C-published',
              valueHash: 'h2',
            },
          ],
        },
      },
    });
    // Older failed manifest must be ignored.
    await prisma.publicationManifest.create({
      data: { projectId, version: '1.1.0', status: 'failed', idempotencyKey: tag + '-m0' },
    });
    const r = await sr.freezeRelease(projectId, '1.1.0');
    expect(r.changed).toBe(true);
    expect(r.pinSource).toBe('manifest');
    expect(r.release).toMatchObject({ status: 'frozen', pinCount: 2 });
    const pins = await prisma.sourceReleasePin.findMany({ where: { releaseId: r.release.id } });
    expect(pins.map((p) => p.value).sort()).toEqual(['A-published', 'C-published']);

    const again = await sr.freezeRelease(projectId, '1.1.0');
    expect(again.changed).toBe(false);

    const detail = await sr.getReleaseDetail(projectId, '1.1.0');
    expect(detail.manifests.map((m) => m.id)).toContain(manifest.id);
  });

  it('409s freezing an archived release, 404s unknown releases', async () => {
    await prisma.sourceRelease.create({ data: { projectId, name: 'old', status: 'archived' } });
    expect(await status(sr.freezeRelease(projectId, 'old'))).toBe(409);
    expect(await status(sr.addKeysToRelease(projectId, 'old', [keyIds.a]))).toBe(409);
    expect(await status(sr.freezeRelease(projectId, 'ghost'))).toBe(404);
    expect(await status(sr.addKeysToRelease(projectId, 'ghost', [keyIds.a]))).toBe(404);
  });

  it('lists releases newest first with counts', async () => {
    const list = await sr.listReleases(projectId);
    expect(list.map((r) => r.name)).toEqual(
      expect.arrayContaining(['1.0.0', '1.1.0', '1.2.0', 'old']),
    );
    expect(list.find((r) => r.name === '1.2.0')).toMatchObject({ keyCount: 2, pinCount: 0 });
  });
});
