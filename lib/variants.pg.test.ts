/**
 * VAR-02: Composable Variants service on a real Postgres (opt-in).
 * Run with LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database
 * (the same URL must be in POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('VAR-02 composable variants on Postgres', () => {
  const tag = 'var02-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let v: typeof import('./variants');
  let orgId = '';
  let projectId = '';
  let otherProjectId = '';
  const keyIds: Record<string, string> = {};
  let otherKeyId = '';
  let baseRevId = '';

  beforeAll(async () => {
    prisma = (await import('@/lib/prisma')).default;
    v = await import('./variants');

    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    orgId = org.id;

    const project = await prisma.project.create({ data: { name: tag, organizationId: orgId } });
    projectId = project.id;

    const otherProject = await prisma.project.create({
      data: { name: tag + '-other', organizationId: orgId },
    });
    otherProjectId = otherProject.id;

    const nsCommon = await prisma.namespace.create({ data: { projectId, name: 'common' } });
    const nsBilling = await prisma.namespace.create({ data: { projectId, name: 'billing' } });
    const nsOther = await prisma.namespace.create({
      data: { projectId: otherProjectId, name: 'common' },
    });

    for (const id of ['greeting', 'cta', 'draftKey']) {
      const k = await prisma.key.create({ data: { namespaceId: nsCommon.id, identifier: id } });
      keyIds[id] = k.id;
    }
    const kInv = await prisma.key.create({
      data: { namespaceId: nsBilling.id, identifier: 'invoice' },
    });
    keyIds.invoice = kInv.id;

    const kOther = await prisma.key.create({
      data: { namespaceId: nsOther.id, identifier: 'foreign' },
    });
    otherKeyId = kOther.id;

    // Seed Base translations + a TranslationRevision so we can verify basedOnBaseRevisionId.
    const tGreeting = await prisma.translation.create({
      data: {
        keyId: keyIds.greeting,
        languageCode: 'en',
        value: 'Hello Base',
        contentStatus: 'active',
      },
    });
    const rev = await prisma.translationRevision.create({
      data: {
        projectId,
        keyId: keyIds.greeting,
        translationId: tGreeting.id,
        languageCode: 'en',
        revision: 1,
        value: 'Hello Base',
        valueHash: 'hash-1',
      },
    });
    baseRevId = rev.id;
    await prisma.translation.update({
      where: { id: tGreeting.id },
      data: { currentRevisionId: baseRevId },
    });

    await prisma.translation.createMany({
      data: [
        { keyId: keyIds.cta, languageCode: 'en', value: 'Buy now', contentStatus: 'active' },
        { keyId: keyIds.cta, languageCode: 'nl', value: 'Koop nu', contentStatus: 'active' },
        {
          keyId: keyIds.draftKey,
          languageCode: 'en',
          value: 'Draft Base',
          contentStatus: 'draft',
        },
        { keyId: keyIds.invoice, languageCode: 'en', value: 'Invoice', contentStatus: 'active' },
      ],
    });
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  const errStatus = async (p: Promise<unknown>): Promise<{ status: number; code: string }> => {
    try {
      await p;
      return { status: 0, code: 'ok' };
    } catch (e) {
      if (e instanceof v.VariantError) return { status: e.status, code: e.code };
      throw e;
    }
  };

  it('rejects reserved and invalid slugs', async () => {
    for (const bad of [
      'base',
      'immutable',
      'latest',
      'current',
      'preview',
      'variants',
      'Bad-Slug',
      '-abc',
    ]) {
      const res = await errStatus(v.createVariant(projectId, { slug: bad, name: 'Bad' }));
      expect(res.status).toBe(400);
    }
  });

  it('enforces 2-level hierarchy (Base -> parent -> child) and rejects invalid graphs', async () => {
    const parent = await v.createVariant(projectId, {
      slug: 'enterprise',
      name: 'Enterprise',
      terminologyInstruction: 'Use formal B2B tone',
    });
    expect(parent.parentId).toBeNull();
    expect(parent.parentSlug).toBeNull();

    // Duplicate slug -> 409
    expect(
      await errStatus(v.createVariant(projectId, { slug: 'enterprise', name: 'Dup' })),
    ).toMatchObject({ status: 409, code: 'slug_exists' });

    // Depth 2 child via parentSlug succeeds
    const child = await v.createVariant(projectId, {
      slug: 'enterprise-eu',
      name: 'Enterprise EU',
      parentSlug: 'enterprise',
    });
    expect(child.parentId).toBe(parent.id);
    expect(child.parentSlug).toBe('enterprise');

    // Depth 3 grandchild fails cleanly with 422
    expect(
      await errStatus(
        v.createVariant(projectId, {
          slug: 'enterprise-eu-nl',
          name: 'Enterprise EU NL',
          parentId: child.id,
        }),
      ),
    ).toMatchObject({ status: 422, code: 'max_hierarchy_depth' });

    // Self-parent fails with 422
    expect(
      await errStatus(v.updateVariant(projectId, 'enterprise', { parentId: parent.id })),
    ).toMatchObject({ status: 422 });

    // Cross-project parent fails with 404
    const foreignParent = await v.createVariant(otherProjectId, {
      slug: 'foreign-root',
      name: 'Foreign Root',
    });
    expect(
      await errStatus(
        v.createVariant(projectId, {
          slug: 'cross-proj',
          name: 'Cross Project',
          parentId: foreignParent.id,
        }),
      ),
    ).toMatchObject({ status: 404, code: 'parent_not_found' });

    // Giving a parent to a root variant that already has active children fails with 422
    const otherRoot = await v.createVariant(projectId, { slug: 'b2c', name: 'B2C' });
    expect(
      await errStatus(v.updateVariant(projectId, 'enterprise', { parentId: otherRoot.id })),
    ).toMatchObject({ status: 422, code: 'max_hierarchy_depth' });

    // Archiving or deleting a parent with active children fails with 409
    expect(await errStatus(v.archiveVariant(projectId, 'enterprise'))).toMatchObject({
      status: 409,
      code: 'variant_has_active_children',
    });
    expect(
      await errStatus(
        v.updateVariant(projectId, 'enterprise', { archivedAt: new Date().toISOString() }),
      ),
    ).toMatchObject({ status: 409, code: 'variant_has_active_children' });
    expect(await errStatus(v.deleteVariant(projectId, 'enterprise'))).toMatchObject({
      status: 409,
      code: 'variant_has_active_children',
    });

    // Attaching to an archived parent fails with 422
    await v.archiveVariant(projectId, 'b2c');
    expect(
      await errStatus(
        v.createVariant(projectId, {
          slug: 'b2c-sub',
          name: 'B2C Sub',
          parentSlug: 'b2c',
        }),
      ),
    ).toMatchObject({ status: 422, code: 'parent_archived' });

    // listVariants hides archived by default, shows with includeArchived: true
    const activeOnly = await v.listVariants(projectId);
    expect(activeOnly.map((x) => x.slug)).toEqual(['enterprise', 'enterprise-eu']);
    const withArchived = await v.listVariants(projectId, { includeArchived: true });
    expect(withArchived.map((x) => x.slug)).toEqual(['enterprise', 'enterprise-eu', 'b2c']);
  });

  it('supports VariantGlossaryTerm CRUD including null-language upsert idempotency', async () => {
    const first = await v.upsertVariantGlossaryTerm(projectId, 'enterprise', {
      sourceTerm: 'customer',
      targetTerm: 'account',
      kind: 'required',
    });
    expect(first.created).toBe(true);
    expect(first.term.languageCode).toBeNull();

    // Upserting same (sourceTerm, languageCode: null) updates instead of duplicating
    const second = await v.upsertVariantGlossaryTerm(projectId, 'enterprise', {
      sourceTerm: 'customer',
      targetTerm: 'enterprise client',
      kind: 'preferred',
    });
    expect(second.created).toBe(false);
    expect(second.term.id).toBe(first.term.id);
    expect(second.term.targetTerm).toBe('enterprise client');

    const forbidden = await v.upsertVariantGlossaryTerm(projectId, 'enterprise', {
      sourceTerm: 'cheap',
      languageCode: 'en',
      kind: 'forbidden',
    });
    expect(forbidden.term.targetTerm).toBeNull();

    const terms = await v.listVariantGlossaryTerms(projectId, 'enterprise');
    expect(terms).toHaveLength(2);

    await v.deleteVariantGlossaryTerm(projectId, 'enterprise', forbidden.term.id);
    expect(await v.listVariantGlossaryTerms(projectId, 'enterprise')).toHaveLength(1);

    // Archived variant rejects glossary writes with 409
    expect(
      await errStatus(
        v.upsertVariantGlossaryTerm(projectId, 'b2c', {
          sourceTerm: 'user',
          targetTerm: 'shopper',
          kind: 'required',
        }),
      ),
    ).toMatchObject({ status: 409, code: 'variant_archived' });
  });

  it('upserts sparse overrides with append-only revisions, basedOnBaseRevisionId, stale clearing, and fallback on delete', async () => {
    // Foreign key -> 404
    expect(
      await errStatus(
        v.upsertVariantOverride(projectId, 'enterprise', {
          keyId: otherKeyId,
          languageCode: 'en',
          value: 'Nope',
        }),
      ),
    ).toMatchObject({ status: 404, code: 'key_not_found' });

    // Create override on parent (enterprise) for greeting/en
    const r1 = await v.upsertVariantOverride(projectId, 'enterprise', {
      keyId: keyIds.greeting,
      languageCode: 'en',
      value: 'Welcome Enterprise',
      contentStatus: 'active',
      actorEmail: 'dev@example.com',
    });
    expect(r1.override.currentRevisionId).toBe(r1.revision.id);
    expect(r1.override.basedOnBaseRevisionId).toBe(baseRevId);
    expect(r1.override.stale).toBe(false);

    // Simulate stale=true then human edit clears stale and appends revision #2
    await prisma.variantOverride.update({
      where: { id: r1.override.id },
      data: { stale: true },
    });

    const r2 = await v.upsertVariantOverride(projectId, 'enterprise', {
      keyId: keyIds.greeting,
      languageCode: 'en',
      value: 'Welcome Enterprise v2',
      contentStatus: 'active',
      origin: 'human',
    });
    expect(r2.override.stale).toBe(false);
    expect(r2.override.currentRevisionId).toBe(r2.revision.id);
    expect(r2.revision.id).not.toBe(r1.revision.id);

    const revs = await prisma.variantOverrideRevision.findMany({
      where: { overrideId: r1.override.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(revs.map((r) => r.value)).toEqual(['Welcome Enterprise', 'Welcome Enterprise v2']);

    // Parent active override on cta/en
    await v.upsertVariantOverride(projectId, 'enterprise', {
      keyId: keyIds.cta,
      languageCode: 'en',
      value: 'Request demo',
      contentStatus: 'active',
    });

    // Child active override on greeting/en, child DRAFT override on cta/en
    await v.upsertVariantOverride(projectId, 'enterprise-eu', {
      keyId: keyIds.greeting,
      languageCode: 'en',
      value: 'Welcome Enterprise EU',
      contentStatus: 'active',
    });
    await v.upsertVariantOverride(projectId, 'enterprise-eu', {
      keyId: keyIds.cta,
      languageCode: 'en',
      value: 'Request EU demo (draft)',
      contentStatus: 'draft',
    });

    // Resolve child WITHOUT drafts:
    // - greeting/en -> child active override ("variant")
    // - cta/en -> falls back past child draft to parent active override ("parent")
    // - cta/nl -> Base ("base")
    // - invoice/en -> Base ("base")
    // - draftKey/en -> excluded
    const resolvedActive = await v.resolveVariantTranslations(projectId, 'enterprise-eu', {
      includeDrafts: false,
    });
    const byKeyLang = Object.fromEntries(
      resolvedActive.map((e) => [`${e.namespace}:${e.key}:${e.languageCode}`, e]),
    );
    expect(byKeyLang['common:greeting:en']).toMatchObject({
      value: 'Welcome Enterprise EU',
      source: 'variant',
    });
    expect(byKeyLang['common:cta:en']).toMatchObject({
      value: 'Request demo',
      source: 'parent',
    });
    expect(byKeyLang['common:cta:nl']).toMatchObject({
      value: 'Koop nu',
      source: 'base',
    });
    expect(byKeyLang['billing:invoice:en']).toMatchObject({
      value: 'Invoice',
      source: 'base',
    });
    expect(byKeyLang['common:draftKey:en']).toBeUndefined();

    // Resolve child WITH drafts:
    // - cta/en -> child draft override ("variant")
    // - draftKey/en -> Base draft ("base")
    const resolvedDrafts = await v.resolveVariantTranslations(projectId, 'enterprise-eu', {
      includeDrafts: true,
      languageCode: 'en',
      namespace: 'common',
    });
    const draftMap = Object.fromEntries(resolvedDrafts.map((e) => [e.key, e]));
    expect(draftMap.cta).toMatchObject({
      value: 'Request EU demo (draft)',
      source: 'variant',
    });
    expect(draftMap.draftKey).toMatchObject({
      value: 'Draft Base',
      source: 'base',
    });
    expect(draftMap.invoice).toBeUndefined(); // filtered by namespace=common

    // Delete child override on greeting/en -> falls back to parent ("Welcome Enterprise v2")
    await v.deleteVariantOverride(projectId, 'enterprise-eu', {
      keyId: keyIds.greeting,
      languageCode: 'en',
    });
    const afterDelete = await v.resolveVariantTranslations(projectId, 'enterprise-eu', {
      languageCode: 'en',
      keyIds: [keyIds.greeting],
    });
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]).toMatchObject({
      value: 'Welcome Enterprise v2',
      source: 'parent',
    });

    // Detaching child allows deleting parent cleanly
    await v.updateVariant(projectId, 'enterprise-eu', { parentId: null });
    const delParent = await v.deleteVariant(projectId, 'enterprise');
    expect(delParent).toMatchObject({ deleted: true, slug: 'enterprise' });
  });
});
