/**
 * VAR-03: Variant publish resolution (release x variant), rollback, and CDN routes on real Postgres.
 * Opt-in: run with LEXISYNC_PG_TEST_URL pointing at a throwaway migrated Postgres (same URL in
 * POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { access, mkdtemp, readFile, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

vi.mock('@/lib/webhooks', async (orig) => {
  const real = await orig<typeof import('@/lib/webhooks')>();
  return { ...real, dispatchWebhooks: async () => {} };
});

describe.skipIf(!url)('VAR-03 variant publish & CDN on Postgres', () => {
  const tag = 'var03-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let sr: typeof import('./source-releases');
  let vars: typeof import('./variants');
  let pm: typeof import('./publish-manifest');
  let paths: typeof import('./cdn-paths');
  let apiVarSlice: typeof import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/[lng]/[ns]/route');
  let apiVarLang: typeof import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/languages/route');
  let apiPrevVarSlice: typeof import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/[lng]/[ns]/route');
  let apiPrevVarLang: typeof import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/languages/route');

  let orgId = '';
  let projectId = '';
  let nsId = '';
  let dataDir = '';
  const savedEnv = { ...process.env };
  const keyIds: Record<string, string> = {};

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'lx-var03-'));
    process.env.CDN_STORAGE = 'fs';
    process.env.CDN_DATA_DIR = dataDir;

    prisma = (await import('@/lib/prisma')).default;
    sr = await import('./source-releases');
    vars = await import('./variants');
    pm = await import('./publish-manifest');
    paths = await import('./cdn-paths');
    apiVarSlice =
      await import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/[lng]/[ns]/route');
    apiVarLang =
      await import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/languages/route');
    apiPrevVarSlice =
      await import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/[lng]/[ns]/route');
    apiPrevVarLang =
      await import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/languages/route');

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
    nsId = ns.id;
    for (const identifier of ['order', 'title', 'cta']) {
      const k = await prisma.key.create({ data: { namespaceId: ns.id, identifier } });
      keyIds[identifier] = k.id;
    }
    await prisma.translation.createMany({
      data: [
        { keyId: keyIds.order, languageCode: 'en', value: 'Order' },
        { keyId: keyIds.order, languageCode: 'nl', value: 'Bestelling' },
        { keyId: keyIds.title, languageCode: 'en', value: 'Base Title' },
        { keyId: keyIds.title, languageCode: 'nl', value: 'Basis Titel' },
        { keyId: keyIds.cta, languageCode: 'en', value: 'Buy now' },
        { keyId: keyIds.cta, languageCode: 'nl', value: 'Koop nu' },
      ],
    });
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
    process.env = savedEnv;
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it('1) project with no variants behaves identically (no extra manifests or variant paths)', async () => {
    const res = await pm.publishWithManifest(projectId, '1.0.0');
    expect(res.status).toBe('published');
    expect(res.variants).toBeUndefined();

    const manifests = await prisma.publicationManifest.findMany({
      where: { projectId, version: '1.0.0' },
    });
    expect(manifests).toHaveLength(1);
    expect(manifests[0].variantSlug).toBe('');

    const catalogs = await prisma.publishedCatalog.findMany({
      where: { projectId, version: '1.0.0' },
    });
    expect(catalogs.every((c) => c.variantSlug === '')).toBe(true);
    await expect(
      access(path.join(dataDir, paths.blobTagPath(projectId, '1.0.0', 'en', 'common'))),
    ).resolves.toBeUndefined();
  });

  it('2) publishes Base + root variant (tickets) + child variant (acme) with child -> parent -> Base precedence, excluding drafts and honoring onlyApproved', async () => {
    const tickets = await vars.createVariant(projectId, { slug: 'tickets', name: 'Tickets' });
    await vars.createVariant(projectId, { slug: 'acme', name: 'Acme', parentId: tickets.id });
    const archivedVar = await vars.createVariant(projectId, { slug: 'legacy', name: 'Legacy' });
    await vars.archiveVariant(projectId, archivedVar.slug);

    // tickets overrides order (active, approved) and title (active, unreviewed)
    await vars.upsertVariantOverride(projectId, 'tickets', {
      keyId: keyIds.order,
      languageCode: 'en',
      value: 'Ticket',
      contentStatus: 'active',
      reviewStatus: 'approved',
    });
    await vars.upsertVariantOverride(projectId, 'tickets', {
      keyId: keyIds.title,
      languageCode: 'en',
      value: 'Tickets Title',
      contentStatus: 'active',
      reviewStatus: 'unreviewed',
    });
    // acme overrides title (active, approved) and cta (draft -> MUST NOT publish)
    await vars.upsertVariantOverride(projectId, 'acme', {
      keyId: keyIds.title,
      languageCode: 'en',
      value: 'Acme Title',
      contentStatus: 'active',
      reviewStatus: 'approved',
    });
    await vars.upsertVariantOverride(projectId, 'acme', {
      keyId: keyIds.cta,
      languageCode: 'en',
      value: 'Acme Draft CTA',
      contentStatus: 'draft',
      reviewStatus: 'approved',
    });

    // Explicit unknown or archived variant fails cleanly before mutating
    await expect(
      pm.publishWithManifest(projectId, '1.1.0', {}, undefined, { variants: ['nope'] }),
    ).rejects.toMatchObject({ status: 404, code: 'variant_not_found' });
    await expect(
      pm.publishWithManifest(projectId, '1.1.0', {}, undefined, { variants: ['legacy'] }),
    ).rejects.toMatchObject({ status: 400, code: 'variant_archived' });

    // Default publish (variants omitted) -> Base + tickets + acme (legacy excluded)
    const pub = await pm.publishWithManifest(projectId, '1.1.0');
    expect(pub.status).toBe('published');
    expect(pub.variants?.map((v) => v.slug).sort()).toEqual(['acme', 'tickets']);

    const readSlice = async (ver: string, slug: string, lng = 'en') => {
      const row = await prisma.publishedCatalog.findUniqueOrThrow({
        where: {
          projectId_version_variantSlug_languageCode_namespace: {
            projectId,
            version: ver,
            variantSlug: slug,
            languageCode: lng,
            namespace: 'common',
          },
        },
      });
      return row.data as Record<string, string>;
    };

    expect(await readSlice('1.1.0', '')).toEqual({
      order: 'Order',
      title: 'Base Title',
      cta: 'Buy now',
    });
    expect(await readSlice('1.1.0', 'tickets')).toEqual({
      order: 'Ticket',
      title: 'Tickets Title',
      cta: 'Buy now',
    });
    expect(await readSlice('1.1.0', 'acme')).toEqual({
      order: 'Ticket', // inherited from parent tickets
      title: 'Acme Title', // child wins over parent
      cta: 'Buy now', // draft override excluded -> Base
    });

    // Disk file written at variant path
    const acmeDisk = JSON.parse(
      await readFile(
        path.join(dataDir, paths.blobTagPath(projectId, '1.1.0', 'en', 'common', 'acme')),
        'utf8',
      ),
    );
    expect(acmeDisk).toEqual({ order: 'Ticket', title: 'Acme Title', cta: 'Buy now' });

    // onlyApproved: true skips unreviewed override on tickets.title (falls back to Base Title)
    const pubApproved = await pm.publishWithManifest(projectId, '1.1.1', {}, ['en'], {
      onlyApproved: true,
      variants: ['tickets', 'acme'],
    });
    expect(pubApproved.status).toBe('published');
    expect(await readSlice('1.1.1', 'tickets')).toEqual({
      order: 'Ticket', // approved
      title: 'Base Title', // unreviewed override skipped
      cta: 'Buy now',
    });
    expect(await readSlice('1.1.1', 'acme')).toEqual({
      order: 'Ticket', // approved parent
      title: 'Acme Title', // approved child
      cta: 'Buy now',
    });
  });

  it('3) composes Source Release (2.14.0 frozen with pins, 2.15.0 open) x Variant (tickets)', async () => {
    await sr.createOrEnsureRelease({ projectId, name: '2.14.0', freezePrevious: false });
    await pm.publishWithManifest(projectId, '2.14.0', {}, undefined, { variants: ['tickets'] });

    // Create 2.15.0 (auto-freezes 2.14.0)
    await sr.createOrEnsureRelease({
      projectId,
      name: '2.15.0',
      basedOn: '2.14.0',
      freezePrevious: true,
    });

    // Add a new key k15 ONLY in 2.15.0, plus an active override on tickets for k15
    const k15 = await prisma.key.create({ data: { namespaceId: nsId, identifier: 'v15only' } });
    await prisma.translation.create({
      data: { keyId: k15.id, languageCode: 'en', value: 'V15 Base' },
    });
    await sr.addKeysToRelease(projectId, '2.15.0', [k15.id]);
    await vars.upsertVariantOverride(projectId, 'tickets', {
      keyId: k15.id,
      languageCode: 'en',
      value: 'V15 Ticket',
      contentStatus: 'active',
    });

    // Hotfix pin on frozen 2.14.0 for cta
    await sr.upsertReleasePin(projectId, '2.14.0', {
      keyId: keyIds.cta,
      languageCode: 'en',
      value: 'Buy 2.14 Hotfix',
    });

    // Republish frozen 2.14.0 + publish open 2.15.0
    const p14 = await pm.publishWithManifest(projectId, '2.14.0', {}, ['en'], {
      variants: ['tickets'],
    });
    const p15 = await pm.publishWithManifest(projectId, '2.15.0', {}, ['en'], {
      variants: ['tickets'],
    });
    expect(p14.releaseId).toBeTruthy();
    expect(p15.releaseId).toBeTruthy();

    const c14 = await prisma.publishedCatalog.findUniqueOrThrow({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version: '2.14.0',
          variantSlug: 'tickets',
          languageCode: 'en',
          namespace: 'common',
        },
      },
    });
    // Frozen 2.14.0 x tickets: has hotfix pin for cta, tickets override for order/title, ZERO v15only leak!
    expect(c14.data).toEqual({
      order: 'Ticket',
      title: 'Tickets Title',
      cta: 'Buy 2.14 Hotfix',
    });

    const c15 = await prisma.publishedCatalog.findUniqueOrThrow({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version: '2.15.0',
          variantSlug: 'tickets',
          languageCode: 'en',
          namespace: 'common',
        },
      },
    });
    // Open 2.15.0 x tickets: has v15only override, does NOT have 2.14.0 hotfix pin
    expect(c15.data).toEqual({
      order: 'Ticket',
      title: 'Tickets Title',
      cta: 'Buy now',
      v15only: 'V15 Ticket',
    });
  });

  it('4) CDN variant route serves variant bundle, returns 404 for unknown/archived, and logs CdnDownloadDaily with variantSlug', async () => {
    const res = await apiVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId,
        version: '2.14.0',
        variantSlug: 'tickets',
        lng: 'en',
        ns: 'common.json',
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      order: 'Ticket',
      title: 'Tickets Title',
      cta: 'Buy 2.14 Hotfix',
    });

    const hitRows = await prisma.cdnDownloadDaily.findMany({
      where: { projectId, version: '2.14.0', variantSlug: 'tickets' },
    });
    expect(hitRows).toHaveLength(1);
    expect(hitRows[0].hits).toBe(1);

    const langRes = await apiVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId, version: '2.14.0', variantSlug: 'tickets' }),
    });
    expect(langRes.status).toBe(200);
    const langBody = await langRes.json();
    expect(langBody.variantSlug).toBe('tickets');
    expect(langBody.languages.map((l: any) => l.code)).toContain('en');

    const archRes = await apiVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId,
        version: '2.14.0',
        variantSlug: 'legacy',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(archRes.status).toBe(404);
  });

  it('5) preview variant route serves release-scoped live working copy + variant overrides', async () => {
    const res15 = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId,
        version: '2.15.0',
        variantSlug: 'acme',
        lng: 'en',
        ns: 'common.json',
      }),
    });
    expect(res15.status).toBe(200);
    expect(await res15.json()).toEqual({
      order: 'Ticket',
      title: 'Acme Title',
      cta: 'Buy now',
      v15only: 'V15 Ticket',
    });

    const langRes = await apiPrevVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId, version: '2.15.0', variantSlug: 'acme' }),
    });
    expect(langRes.status).toBe(200);
    expect((await langRes.json()).variantSlug).toBe('acme');

    const archRes = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId,
        version: '2.15.0',
        variantSlug: 'legacy',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(archRes.status).toBe(404);
  });

  it('6) rollback restores a variant manifest without clobbering Base', async () => {
    const first = await pm.publishWithManifest(projectId, '3.0.0', {}, ['en'], {
      variants: ['tickets'],
    });
    const firstVariantManifestId = first.variants![0].manifestId;

    // Change tickets override and republish 3.0.0
    await vars.upsertVariantOverride(projectId, 'tickets', {
      keyId: keyIds.order,
      languageCode: 'en',
      value: 'Pass',
      contentStatus: 'active',
    });
    await pm.publishWithManifest(projectId, '3.0.0', {}, ['en'], { variants: ['tickets'] });

    const beforeRollback = await prisma.publishedCatalog.findUniqueOrThrow({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version: '3.0.0',
          variantSlug: 'tickets',
          languageCode: 'en',
          namespace: 'common',
        },
      },
    });
    expect((beforeRollback.data as Record<string, string>).order).toBe('Pass');

    // Roll back ONLY the tickets variant manifest
    const rb = await pm.rollbackToManifest(firstVariantManifestId);
    expect(rb.status).toBe('published');
    expect(rb.variantSlug).toBe('tickets');

    const afterRollback = await prisma.publishedCatalog.findUniqueOrThrow({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version: '3.0.0',
          variantSlug: 'tickets',
          languageCode: 'en',
          namespace: 'common',
        },
      },
    });
    expect((afterRollback.data as Record<string, string>).order).toBe('Ticket');

    // Base remains untouched
    const baseAfter = await prisma.publishedCatalog.findUniqueOrThrow({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version: '3.0.0',
          variantSlug: '',
          languageCode: 'en',
          namespace: 'common',
        },
      },
    });
    expect((baseAfter.data as Record<string, string>).order).toBe('Order');
  });
});
