/**
 * VAR-06: variant stale detection & quality signals on a real Postgres (opt-in).
 * Run with LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database
 * (the same URL must be in POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('VAR-06 variant stale + quality on Postgres', () => {
  const tag = 'var06-' + Date.now();
  let prisma: typeof import('@/lib/prisma').default;
  let v: typeof import('./variants');
  let q: typeof import('./variant-quality');
  let rev: typeof import('./revisions');
  let orgId = '';
  let projectId = '';
  let plainProjectId = '';
  const k: Record<string, string> = {};

  const staleOf = async (slug: string, keyId: string, languageCode: string) =>
    (
      await prisma.variantOverride.findFirst({
        where: { variant: { projectId, slug }, keyId, languageCode },
        select: { stale: true },
      })
    )?.stale;

  const resetStale = () =>
    prisma.variantOverride.updateMany({
      where: { variant: { projectId } },
      data: { stale: false },
    });

  const addOverride = (
    slug: string,
    keyId: string,
    languageCode: string,
    value: string,
    extra = {},
  ) => v.upsertVariantOverride(projectId, slug, { keyId, languageCode, value, ...extra });

  beforeAll(async () => {
    prisma = (await import('@/lib/prisma')).default;
    v = await import('./variants');
    q = await import('./variant-quality');
    rev = await import('./revisions');

    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    orgId = org.id;
    const project = await prisma.project.create({
      data: { name: tag, organizationId: orgId, referenceLng: 'en' },
    });
    projectId = project.id;
    plainProjectId = (
      await prisma.project.create({ data: { name: tag + '-plain', organizationId: orgId } })
    ).id;
    for (const code of ['nl', 'de']) {
      await prisma.projectLanguage.create({ data: { projectId, code } });
    }
    const ns = await prisma.namespace.create({ data: { projectId, name: 'common' } });
    for (const id of ['tasks', 'other']) {
      k[id] = (await prisma.key.create({ data: { namespaceId: ns.id, identifier: id } })).id;
    }
    const base: [string, string, string][] = [
      ['tasks', 'en', 'Open tasks'],
      ['tasks', 'nl', 'Open taken'],
      ['tasks', 'de', 'Offene Aufgaben'],
      ['other', 'en', 'Hello world'],
      ['other', 'nl', 'Hallo wereld'],
    ];
    for (const [id, languageCode, value] of base) {
      await rev.writeTranslationValue({
        projectId,
        keyId: k[id],
        languageCode,
        value,
        origin: 'human',
        referenceLng: 'en',
      });
    }

    await v.createVariant(projectId, { slug: 'tickets', name: 'Tickets' });
    await v.createVariant(projectId, { slug: 'acme', name: 'Acme', parentSlug: 'tickets' });
    await v.createVariant(projectId, { slug: 'old', name: 'Old' });
    await v.upsertVariantGlossaryTerm(projectId, 'tickets', {
      sourceTerm: 'task',
      kind: 'preferred',
      targetTerm: 'ticket',
    });
    for (const slug of ['tickets', 'acme', 'old']) {
      for (const lang of ['nl', 'de']) {
        await addOverride(slug, k.tasks, lang, slug + ' ' + lang);
      }
    }
    await v.archiveVariant(projectId, 'old');
  });

  afterAll(async () => {
    if (orgId) await prisma.organization.delete({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  it('1. Base target-language edit marks only that (keyId, language) across non-archived variants', async () => {
    await resetStale();
    const r = await rev.writeTranslationValue({
      projectId,
      keyId: k.tasks,
      languageCode: 'nl',
      value: 'Openstaande taken',
      origin: 'human',
      referenceLng: 'en',
    });
    expect(r.changed).toBe(true);
    for (const slug of ['tickets', 'acme']) {
      expect(await staleOf(slug, k.tasks, 'nl')).toBe(true);
      expect(await staleOf(slug, k.tasks, 'de')).toBe(false);
    }
    expect(await staleOf('old', k.tasks, 'nl')).toBe(false);

    // No-op save does not mark anything.
    await resetStale();
    const same = await rev.writeTranslationValue({
      projectId,
      keyId: k.tasks,
      languageCode: 'nl',
      value: 'Openstaande taken',
      origin: 'human',
      referenceLng: 'en',
    });
    expect(same.changed).toBe(false);
    expect(await staleOf('tickets', k.tasks, 'nl')).toBe(false);
  });

  it('2. Base source-language edit marks all language overrides for the key', async () => {
    await resetStale();
    await rev.writeTranslationValue({
      projectId,
      keyId: k.tasks,
      languageCode: 'en',
      value: 'Open tasks now',
      origin: 'human',
      referenceLng: 'en',
    });
    for (const slug of ['tickets', 'acme']) {
      expect(await staleOf(slug, k.tasks, 'nl')).toBe(true);
      expect(await staleOf(slug, k.tasks, 'de')).toBe(true);
    }
    expect(await staleOf('old', k.tasks, 'de')).toBe(false);
  });

  it('3. Re-saving the override clears stale', async () => {
    expect(await staleOf('tickets', k.tasks, 'nl')).toBe(true);
    const saved = await addOverride('tickets', k.tasks, 'nl', 'tickets nl v2');
    expect(saved.override.stale).toBe(false);
    expect(saved.revision).toBeTruthy();
    // Regeneration path (AI) writes draft overrides through the same upsert.
    const regen = await addOverride('acme', k.tasks, 'de', 'acme de ai', {
      contentStatus: 'draft',
      origin: 'ai',
    });
    expect(regen.override.stale).toBe(false);
  });

  it('4. New Base key with a glossary term shows up as missing; overrides (own or active parent) remove it', async () => {
    const ns = await prisma.namespace.findFirstOrThrow({ where: { projectId, name: 'common' } });
    k.fresh = (await prisma.key.create({ data: { namespaceId: ns.id, identifier: 'fresh' } })).id;
    for (const [languageCode, value] of [
      ['en', 'Create a new task'],
      ['nl', 'Maak een nieuwe taak'],
      ['de', 'Neue Aufgabe erstellen'],
    ]) {
      await rev.writeTranslationValue({
        projectId,
        keyId: k.fresh,
        languageCode,
        value,
        origin: 'sync',
        referenceLng: 'en',
      });
    }
    const missingFor = async (slug: string, languageCode?: string) => {
      const rep = await q.evaluateVariantQualityBySlug(projectId, slug, { languageCode });
      return rep.missingOverrides
        .filter((m) => m.keyId === k.fresh)
        .map((m) => m.languageCode)
        .sort();
    };
    expect(await missingFor('tickets')).toEqual(['de', 'en', 'nl']);
    const rep = await q.evaluateVariantQualityBySlug(projectId, 'tickets');
    expect(rep.missingOverrides.find((m) => m.keyId === k.fresh)).toMatchObject({
      kind: 'variant_missing_override',
      matchedTerms: ['task'],
      identifier: 'fresh',
      namespace: 'common',
    });
    // Child inherits the parent glossary term.
    expect(await missingFor('acme')).toEqual(['de', 'en', 'nl']);

    await addOverride('tickets', k.fresh, 'nl', 'parent nl', { contentStatus: 'draft' });
    // Draft parent override does not cover the child.
    expect(await missingFor('acme')).toEqual(['de', 'en', 'nl']);
    await addOverride('tickets', k.fresh, 'nl', 'parent nl');
    expect(await missingFor('tickets')).toEqual(['de', 'en']);
    expect(await missingFor('acme')).toEqual(['de', 'en']);

    await addOverride('acme', k.fresh, 'de', 'child de', { contentStatus: 'draft' });
    expect(await missingFor('acme')).toEqual(['en']);
    expect(await missingFor('acme', 'en')).toEqual(['en']);
    expect(await missingFor('acme', 'de')).toEqual([]);

    // Unrelated keys never show up.
    expect(rep.missingOverrides.some((m) => m.keyId === k.other)).toBe(false);
  });

  it('reports stale list, draft count and summary; 404 on unknown slug', async () => {
    await resetStale();
    await prisma.variantOverride.updateMany({
      where: { variant: { projectId, slug: 'acme' }, keyId: k.tasks, languageCode: 'de' },
      data: { stale: true },
    });
    const rep = await q.evaluateVariantQualityBySlug(projectId, 'acme');
    expect(rep.staleOverrides).toHaveLength(1);
    expect(rep.staleOverrides[0]).toMatchObject({
      keyId: k.tasks,
      languageCode: 'de',
      kind: 'variant_stale',
      identifier: 'tasks',
    });
    expect(rep.summary.staleCount).toBe(1);
    expect(rep.summary.draftCount).toBe(rep.draftOverrides);
    expect(rep.draftOverrides).toBeGreaterThanOrEqual(1);
    const nl = await q.evaluateVariantQualityBySlug(projectId, 'acme', { languageCode: 'nl' });
    expect(nl.staleOverrides).toHaveLength(0);
    await expect(q.evaluateVariantQualityBySlug(projectId, 'nope')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('5. Base publish quality gates are unaffected by variant signals', async () => {
    const quality = await import('./quality');
    // Stale + missing variant signals exist, yet Base validation reports no variant codes.
    const report = await quality.validateProject(projectId, { persist: true });
    const codes = JSON.stringify(report);
    expect(codes.includes('variant_')).toBe(false);
    const issues = await prisma.qualityIssue.findMany({ where: { projectId } });
    expect(issues.some((i) => i.code.startsWith('variant_'))).toBe(false);
    const summary = await quality.qualityStatusSummaryFast(projectId);
    expect(JSON.stringify(summary).includes('variant_')).toBe(false);
  });
});
