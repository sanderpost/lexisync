/**
 * SR-04: release-scoped publishWithManifest on a real Postgres (opt-in). Run with
 * LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database (the same URL must be in
 * POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { mkdtemp, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;
const hooks: { event: string; payload: Record<string, unknown> }[] = [];

vi.mock('@/lib/webhooks', async (orig) => {
  const real = await orig<typeof import('@/lib/webhooks')>();
  return {
    ...real,
    dispatchWebhooks: async (_p: string, event: string, payload: Record<string, unknown>) => {
      hooks.push({ event, payload });
    },
  };
});

describe.skipIf(!url)('SR-04 release-scoped publish on Postgres', () => {
  const tag = 'sr04-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let sr: typeof import('./source-releases');
  let pm: typeof import('./publish-manifest');
  let orgId = '';
  let projectId = '';
  let dataDir = '';
  const savedEnv = { ...process.env };
  const keyIds: Record<string, string> = {};

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'lx-sr04-'));
    process.env.CDN_STORAGE = 'fs';
    process.env.CDN_DATA_DIR = dataDir;
    prisma = (await import('@/lib/prisma')).default;
    sr = await import('./source-releases');
    pm = await import('./publish-manifest');
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    orgId = org.id;
    const project = await prisma.project.create({ data: { name: tag, organizationId: orgId } });
    projectId = project.id;
    await prisma.projectLanguage.createMany({
      data: [
        { projectId, code: 'en', name: 'English', isSource: true },
        { projectId, code: 'nl', name: 'Nederlands' },
      ],
    });
    const ns = await prisma.namespace.create({ data: { projectId, name: 'common' } });
    for (const identifier of ['a', 'b']) {
      const k = await prisma.key.create({ data: { namespaceId: ns.id, identifier } });
      keyIds[identifier] = k.id;
    }
    await prisma.translation.createMany({
      data: [
        { keyId: keyIds.a, languageCode: 'en', value: 'A' },
        { keyId: keyIds.a, languageCode: 'nl', value: 'A-nl' },
        { keyId: keyIds.b, languageCode: 'en', value: 'B' },
        { keyId: keyIds.b, languageCode: 'nl', value: 'B-nl' },
      ],
    });
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
    process.env = savedEnv;
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  const entriesOf = async (manifestId: string) => {
    const rows = await prisma.publicationManifestEntry.findMany({ where: { manifestId } });
    return rows.map((e) => e.identifier + '/' + e.languageCode + '=' + e.value).sort();
  };
  const catalogOf = async (version: string) => {
    const rows = await prisma.publishedCatalog.findMany({ where: { projectId, version } });
    const out: string[] = [];
    for (const r of rows) {
      for (const [k, v] of Object.entries(r.data as Record<string, string>)) {
        out.push(r.languageCode + '/' + k + '=' + v);
      }
    }
    return out.sort();
  };
  const manifestRow = (id: string) =>
    prisma.publicationManifest.findUniqueOrThrow({ where: { id } });
  const status = async (p: Promise<unknown>) => {
    try {
      await p;
      return 0;
    } catch (e) {
      return e instanceof sr.SourceReleaseError ? e.status : -1;
    }
  };

  let legacyManifestId = '';
  let frozenManifestId = '';

  it('1. unregistered version tag behaves as before (releaseId null, full working copy)', async () => {
    const res = await pm.publishWithManifest(projectId, 'legacy-tag');
    expect(res.status).toBe('published');
    expect(res.releaseId).toBeNull();
    legacyManifestId = res.manifestId;
    expect((await manifestRow(res.manifestId)).releaseId).toBeNull();
    expect(await entriesOf(res.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl', 'b/en=B', 'b/nl=B-nl']);
    const hook = hooks.filter((h) => h.event === 'publish').at(-1);
    expect(hook?.payload.releaseId).toBeNull();
  });

  it('2. publishing open release 2.15.0 includes only keys in its key manifest', async () => {
    await sr.createOrEnsureRelease({
      projectId,
      name: '2.15.0',
      keys: [{ namespace: 'common', identifier: 'a' }],
      freezePrevious: false,
    });
    const rel = await prisma.sourceRelease.findUniqueOrThrow({
      where: { projectId_name: { projectId, name: '2.15.0' } },
    });
    const res = await pm.publishWithManifest(projectId, '2.15.0');
    expect(res.status).toBe('published');
    expect(res.releaseId).toBe(rel.id);
    expect((await manifestRow(res.manifestId)).releaseId).toBe(rel.id);
    expect(await entriesOf(res.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl']);
    expect(await catalogOf('2.15.0')).toEqual(['en/a=A', 'nl/a=A-nl']);
    const hook = hooks.filter((h) => h.event === 'publish').at(-1);
    expect(hook?.payload.releaseId).toBe(rel.id);
  });

  it('2b. open release gate ignores blocking issues on keys outside the release', async () => {
    await prisma.project.update({
      where: { id: projectId },
      data: { qualityConfig: { blockPublishOn: ['empty_value'] } },
    });
    await prisma.translation.update({
      where: { keyId_languageCode: { keyId: keyIds.b, languageCode: 'nl' } },
      data: { value: '' },
    });
    const blockedLegacy = await pm.publishWithManifest(projectId, 'legacy-tag-2');
    expect(blockedLegacy.status).toBe('blocked');
    const res = await pm.publishWithManifest(projectId, '2.15.0');
    expect(res.status).toBe('published');
    await prisma.translation.update({
      where: { keyId_languageCode: { keyId: keyIds.b, languageCode: 'nl' } },
      data: { value: 'B-nl' },
    });
    await prisma.project.update({ where: { id: projectId }, data: { qualityConfig: {} } });
  });

  it('3. freezing 2.14.0, then newer keys/edits for 2.15.0 never leak into republished 2.14.0', async () => {
    // Register 2.14.0 with both keys, publish it, then freeze it.
    const r214 = await sr.createOrEnsureRelease({
      projectId,
      name: '2.14.0',
      keys: [
        { namespace: 'common', identifier: 'a' },
        { namespace: 'common', identifier: 'b' },
      ],
      freezePrevious: false,
    });
    void r214;
    const first = await pm.publishWithManifest(projectId, '2.14.0');
    expect(first.status).toBe('published');
    await sr.freezeRelease(projectId, '2.14.0');

    // Newer work for 2.15.0: new key c + edited values.
    const ns = await prisma.namespace.findFirstOrThrow({ where: { projectId, name: 'common' } });
    const c = await prisma.key.create({ data: { namespaceId: ns.id, identifier: 'c' } });
    keyIds.c = c.id;
    await prisma.translation.createMany({
      data: [
        { keyId: c.id, languageCode: 'en', value: 'C-215' },
        { keyId: c.id, languageCode: 'nl', value: 'C-215-nl' },
      ],
    });
    await sr.addKeysToRelease(projectId, '2.15.0', [{ namespace: 'common', identifier: 'c' }]);
    await prisma.translation.update({
      where: { keyId_languageCode: { keyId: keyIds.a, languageCode: 'en' } },
      data: { value: 'A-215' },
    });
    await prisma.translation.update({
      where: { keyId_languageCode: { keyId: keyIds.b, languageCode: 'nl' } },
      data: { value: 'B-nl-215' },
    });
    const open = await pm.publishWithManifest(projectId, '2.15.0');
    expect(await entriesOf(open.manifestId)).toEqual([
      'a/en=A-215',
      'a/nl=A-nl',
      'c/en=C-215',
      'c/nl=C-215-nl',
    ]);

    const rel = await prisma.sourceRelease.findUniqueOrThrow({
      where: { projectId_name: { projectId, name: '2.14.0' } },
    });
    const re = await pm.publishWithManifest(projectId, '2.14.0');
    expect(re.status).toBe('published');
    expect(re.releaseId).toBe(rel.id);
    frozenManifestId = re.manifestId;
    expect(await entriesOf(re.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl', 'b/en=B', 'b/nl=B-nl']);
    expect(await catalogOf('2.14.0')).toEqual(['en/a=A', 'en/b=B', 'nl/a=A-nl', 'nl/b=B-nl']);
  });

  it('4. hotfix pin on frozen 2.14.0 reaches its CDN on republish; 2.15.0 untouched', async () => {
    const before215 = await catalogOf('2.15.0');
    await sr.upsertReleasePin(projectId, '2.14.0', {
      keyId: keyIds.b,
      languageCode: 'en',
      value: 'B-hotfix',
    });
    const res = await pm.publishWithManifest(projectId, '2.14.0');
    expect(res.status).toBe('published');
    expect(res.manifestId).not.toBe(frozenManifestId);
    expect(await entriesOf(res.manifestId)).toEqual([
      'a/en=A',
      'a/nl=A-nl',
      'b/en=B-hotfix',
      'b/nl=B-nl',
    ]);
    expect(await catalogOf('2.14.0')).toEqual([
      'en/a=A',
      'en/b=B-hotfix',
      'nl/a=A-nl',
      'nl/b=B-nl',
    ]);
    expect(await catalogOf('2.15.0')).toEqual(before215);
    // languages filter applies to pins
    const only = await pm.publishWithManifest(projectId, '2.14.0', {}, ['nl']);
    expect(await entriesOf(only.manifestId)).toEqual(['a/nl=A-nl', 'b/nl=B-nl']);
  });

  it('4b. frozen publish preserves the pin translationRevisionId on manifest entries', async () => {
    const rel = await prisma.sourceRelease.findUniqueOrThrow({
      where: { projectId_name: { projectId, name: '2.14.0' } },
    });
    const pins = await prisma.sourceReleasePin.findMany({ where: { releaseId: rel.id } });
    const res = await pm.publishWithManifest(projectId, '2.14.0');
    const entries = await prisma.publicationManifestEntry.findMany({
      where: { manifestId: res.manifestId },
    });
    for (const e of entries) {
      const pin = pins.find((p) => p.keyId === e.keyId && p.languageCode === e.languageCode);
      expect(e.translationRevisionId).toBe(pin?.translationRevisionId ?? null);
    }
  });

  it('5. publishing an archived release is rejected with 409', async () => {
    await sr.createOrEnsureRelease({ projectId, name: 'old-archived', freezePrevious: false });
    await prisma.sourceRelease.update({
      where: { projectId_name: { projectId, name: 'old-archived' } },
      data: { status: 'archived' },
    });
    const before = await prisma.publicationManifest.count({
      where: { projectId, version: 'old-archived' },
    });
    expect(await status(pm.publishWithManifest(projectId, 'old-archived'))).toBe(409);
    expect(
      await prisma.publicationManifest.count({ where: { projectId, version: 'old-archived' } }),
    ).toBe(before);
  });

  it('6. rollback onto a release tag preserves releaseId and rejects archived with 409', async () => {
    const rel = await prisma.sourceRelease.findUniqueOrThrow({
      where: { projectId_name: { projectId, name: '2.14.0' } },
    });
    const rb = await pm.rollbackToManifest(frozenManifestId, {}, '2.14.0');
    expect(rb.status).toBe('published');
    expect(rb.releaseId).toBe(rel.id);
    expect((await manifestRow(rb.manifestId)).releaseId).toBe(rel.id);
    expect(await catalogOf('2.14.0')).toEqual(['en/a=A', 'en/b=B', 'nl/a=A-nl', 'nl/b=B-nl']);

    const legacy = await pm.rollbackToManifest(legacyManifestId);
    expect(legacy.releaseId).toBeNull();

    expect(await status(pm.rollbackToManifest(frozenManifestId, {}, 'old-archived'))).toBe(409);
  });
});
