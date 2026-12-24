/**
 * P2-13 round trip against a real Postgres (opt-in): build a project with keys, translations
 * (draft, approved, rejected), glossary, translation memory and a screenshot, export it, restore
 * it into another organization and compare. Run with LEXISYNC_PG_TEST_URL pointing at a
 * throwaway, migrated database (the same URL must be in POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

describe.skipIf(!url)('P2-13 backup export and restore on Postgres', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lexisync-backup-'));
  const orgIds: string[] = [];
  afterAll(async () => {
    const { default: prisma } = await import('@/lib/prisma');
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: 'project.backup' } } });
    rmSync(dir, { recursive: true, force: true });
  });

  it('restores everything as a new project in another organization', async () => {
    process.env.CDN_STORAGE = 'fs';
    process.env.CDN_DATA_DIR = dir;
    const { default: prisma } = await import('@/lib/prisma');
    const { ensureKey, writeTranslationValue } = await import('@/lib/revisions');
    const { putScreenshot } = await import('@/lib/screenshot-storage');
    const { readScreenshot } = await import('@/lib/screenshot-storage');
    const { buildProjectBackup } = await import('./export');
    const { restoreProjectBackup } = await import('./restore');
    const { exchangeTm } = await import('@/lib/tm-glossary/tm-service');
    const { serializeTmx } = await import('@/lib/formats/tmx');

    const stamp = Date.now().toString(36);
    const orgA = await prisma.organization.create({ data: { name: 'A', slug: `bk-a-${stamp}` } });
    const orgB = await prisma.organization.create({ data: { name: 'B', slug: `bk-b-${stamp}` } });
    orgIds.push(orgA.id, orgB.id);
    const project = await prisma.project.create({
      data: {
        name: 'Shop',
        organizationId: orgA.id,
        referenceLng: 'en',
        sourceLanguage: 'en',
        qualityConfig: { placeholders: true },
        reviewQueueThreshold: 7,
        languages: {
          create: [
            { code: 'en', name: 'English', isSource: true },
            { code: 'nl', name: 'Nederlands', reviewRequired: true },
            { code: 'de', name: 'Deutsch' },
          ],
        },
      },
    });
    const pid = project.id;
    const base = { projectId: pid, referenceLng: 'en', origin: 'human' as const };
    const k1 = await ensureKey(pid, 'common', 'cart.title');
    const k2 = await ensureKey(pid, 'checkout', 'pay.button');
    await prisma.key.update({
      where: { id: k1.keyId },
      data: { description: 'Header', maxLength: 20, tags: ['cart'] },
    });
    await writeTranslationValue({ ...base, keyId: k1.keyId, languageCode: 'en', value: 'Cart' });
    const nl = await writeTranslationValue({
      ...base,
      keyId: k1.keyId,
      languageCode: 'nl',
      value: 'Winkelwagen',
    });
    await prisma.translation.update({
      where: { id: nl.translationId },
      data: { reviewStatus: 'approved', approvedRevisionId: nl.revisionId },
    });
    await writeTranslationValue({
      ...base,
      keyId: k1.keyId,
      languageCode: 'de',
      value: 'Korb',
      contentStatus: 'draft',
    });
    await writeTranslationValue({
      ...base,
      keyId: k2.keyId,
      languageCode: 'en',
      value: 'Pay {{amount}}',
    });
    const de2 = await writeTranslationValue({
      ...base,
      keyId: k2.keyId,
      languageCode: 'de',
      value: 'Zahlen',
    });
    await prisma.translation.update({
      where: { id: de2.translationId },
      data: { reviewStatus: 'rejected', reviewReason: 'Placeholder missing' },
    });
    await prisma.glossaryTerm.create({
      data: {
        projectId: pid,
        sourceTerm: 'Cart',
        languageCode: 'nl',
        targetTerm: 'Winkelwagen',
        kind: 'required',
        notes: 'UI',
      },
    });
    await exchangeTm({
      organizationId: orgA.id,
      projectId: pid,
      content: serializeTmx([
        {
          sourceLanguage: 'en',
          targetLanguage: 'nl',
          sourceText: 'Cart',
          targetText: 'Winkelwagen',
        },
        { sourceLanguage: 'en', targetLanguage: 'de', sourceText: 'Pay', targetText: 'Zahlen' },
      ]).output,
      mode: 'import',
      conflict: 'overwrite',
      actor: { userId: null, email: null },
      via: 'dashboard',
    });
    const stored = await putScreenshot(`_private/screenshots/${pid}/s1.png`, PNG, 'image/png');
    const shot = await prisma.screenshot.create({
      data: {
        projectId: pid,
        path: stored,
        width: 1,
        height: 1,
        contentType: 'image/png',
        bytes: PNG.length,
      },
    });
    await prisma.keyScreenshot.create({
      data: { keyId: k1.keyId, screenshotId: shot.id, rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
    });

    const exported = await buildProjectBackup(orgA.id, pid);
    if (!exported.ok) throw new Error(exported.error);
    expect(exported.manifest.counts).toMatchObject({
      keys: 2,
      translations: 5,
      glossaryTerms: 1,
      tmEntries: 2,
      screenshots: 1,
    });

    const restored = await restoreProjectBackup({
      organizationId: orgB.id,
      bytes: exported.bytes,
      actor: { userId: null, email: 'restore@example.com' },
    });
    if (!restored.ok) throw new Error(restored.error);
    expect(restored.counts).toEqual({
      languages: 3,
      namespaces: 2,
      keys: 2,
      translations: 5,
      glossaryTerms: 1,
      tmEntries: 2,
      screenshots: 1,
    });
    expect(restored.warnings).toEqual([]);

    const copy = await prisma.project.findUniqueOrThrow({
      where: { id: restored.projectId },
      include: { languages: { orderBy: { code: 'asc' } } },
    });
    expect(copy.organizationId).toBe(orgB.id);
    expect(copy.reviewQueueThreshold).toBe(7);
    expect(copy.qualityConfig).toEqual({ placeholders: true });
    expect(copy.languages.map((l) => [l.code, l.isSource, l.reviewRequired])).toEqual([
      ['de', false, null],
      ['en', true, null],
      ['nl', false, true],
    ]);
    const rows = await prisma.translation.findMany({
      where: { key: { namespace: { projectId: copy.id } } },
      include: { key: { include: { namespace: true } } },
    });
    const get = (ns: string, key: string, lng: string) =>
      rows.find(
        (r) => r.key.namespace.name === ns && r.key.identifier === key && r.languageCode === lng,
      );
    const nlCopy = get('common', 'cart.title', 'nl');
    expect(nlCopy).toMatchObject({ value: 'Winkelwagen', reviewStatus: 'approved', stale: false });
    expect(nlCopy?.currentRevisionId).toBeTruthy();
    expect(nlCopy?.approvedRevisionId).toBe(nlCopy?.currentRevisionId);
    expect(get('common', 'cart.title', 'de')).toMatchObject({
      contentStatus: 'draft',
      approvedRevisionId: null,
    });
    expect(get('checkout', 'pay.button', 'de')).toMatchObject({
      reviewStatus: 'rejected',
      reviewReason: 'Placeholder missing',
    });
    expect(get('common', 'cart.title', 'en')).toMatchObject({ isReference: true });
    const key = await prisma.key.findFirstOrThrow({
      where: { identifier: 'cart.title', namespace: { projectId: copy.id } },
      include: { screenshots: { include: { screenshot: true } } },
    });
    expect(key).toMatchObject({ description: 'Header', maxLength: 20, tags: ['cart'] });
    expect(key.screenshots[0].rect).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
    expect(key.screenshots[0].screenshot.path).toContain(copy.id);
    expect([...((await readScreenshot(key.screenshots[0].screenshot.path)) ?? [])]).toEqual([
      ...PNG,
    ]);
    const revisions = await prisma.translationRevision.findMany({ where: { projectId: copy.id } });
    expect(revisions).toHaveLength(5);
    expect(revisions.every((r) => r.origin === 'restore' && r.revision === 1)).toBe(true);
    expect(await prisma.glossaryTerm.count({ where: { projectId: copy.id } })).toBe(1);
    expect(
      await prisma.translationMemoryEntry.count({
        where: { organizationId: orgB.id, projectId: copy.id },
      }),
    ).toBe(2);

    // The original is untouched.
    expect(
      await prisma.translation.count({ where: { key: { namespace: { projectId: pid } } } }),
    ).toBe(5);

    // A second export of the copy holds the same content.
    const again = await buildProjectBackup(orgB.id, copy.id);
    if (!again.ok) throw new Error(again.error);
    expect(again.manifest.counts).toEqual(exported.manifest.counts);
  }, 60_000);
  it('round-trips Content Variants (root, child, glossary, overrides) and restores older backups', async () => {
    process.env.CDN_STORAGE = 'fs';
    process.env.CDN_DATA_DIR = dir;
    const { default: prisma } = await import('@/lib/prisma');
    const { ensureKey, writeTranslationValue } = await import('@/lib/revisions');
    const { buildProjectBackup } = await import('./export');
    const { restoreProjectBackup } = await import('./restore');
    const { readZip, writeZip } = await import('@/lib/formats/zip-safe');

    const stamp = Date.now().toString(36);
    const orgA = await prisma.organization.create({ data: { name: 'A', slug: 'bv-a-' + stamp } });
    const orgB = await prisma.organization.create({ data: { name: 'B', slug: 'bv-b-' + stamp } });
    orgIds.push(orgA.id, orgB.id);
    const project = await prisma.project.create({
      data: {
        name: 'Variants',
        organizationId: orgA.id,
        referenceLng: 'en',
        sourceLanguage: 'en',
        languages: { create: [{ code: 'en', isSource: true }, { code: 'nl' }] },
      },
    });
    const pid = project.id;
    const k1 = await ensureKey(pid, 'common', 'issue.title');
    const k2 = await ensureKey(pid, 'common', 'issue.open');
    const base = { projectId: pid, referenceLng: 'en', origin: 'human' as const };
    for (const k of [k1, k2]) {
      await writeTranslationValue({ ...base, keyId: k.keyId, languageCode: 'en', value: 'Issue' });
      await writeTranslationValue({
        ...base,
        keyId: k.keyId,
        languageCode: 'nl',
        value: 'Probleem',
      });
    }
    // Child is created before the root so the export/restore order is not just creation order.
    const tickets = await prisma.variant.create({
      data: {
        projectId: pid,
        slug: 'tickets',
        name: 'Tickets',
        terminologyInstruction: 'Use ticket instead of issue.',
      },
    });
    const acme = await prisma.variant.create({
      data: { projectId: pid, slug: 'acme', name: 'Acme', parentId: tickets.id },
    });
    const old = await prisma.variant.create({
      data: {
        projectId: pid,
        slug: 'legacy',
        name: 'Legacy',
        archivedAt: new Date('2026-12-01T00:00:00Z'),
      },
    });
    await prisma.variantGlossaryTerm.createMany({
      data: [
        {
          variantId: tickets.id,
          sourceTerm: 'issue',
          languageCode: 'nl',
          targetTerm: 'ticket',
          kind: 'required',
          notes: 'UI',
        },
        {
          variantId: acme.id,
          sourceTerm: 'ticket',
          languageCode: null,
          targetTerm: null,
          kind: 'forbidden',
          caseSensitive: true,
          enabled: false,
        },
      ],
    });
    await prisma.variantOverride.createMany({
      data: [
        {
          variantId: tickets.id,
          keyId: k1.keyId,
          languageCode: 'nl',
          value: 'Ticket',
          contentStatus: 'active',
          reviewStatus: 'approved',
          origin: 'human',
          stale: false,
        },
        {
          variantId: tickets.id,
          keyId: k2.keyId,
          languageCode: 'nl',
          value: 'Open tickets',
          contentStatus: 'draft',
          reviewStatus: 'unreviewed',
          origin: 'ai',
          stale: true,
        },
        {
          variantId: acme.id,
          keyId: k1.keyId,
          languageCode: 'en',
          value: 'Case',
          contentStatus: 'active',
          reviewStatus: 'rejected',
          origin: 'import',
          stale: false,
        },
      ],
    });

    const exported = await buildProjectBackup(orgA.id, pid);
    if (!exported.ok) throw new Error(exported.error);
    const entries = readZip(exported.bytes, { maxUncompressed: 10_000_000 });
    const variantsFile = entries.find((e) => e.name === 'variants.json');
    expect(variantsFile).toBeTruthy();
    const json = JSON.parse(new TextDecoder().decode(variantsFile!.bytes));
    expect(
      json.variants.map((v: { slug: string; parent: string | null }) => [v.slug, v.parent]),
    ).toEqual([
      ['legacy', null],
      ['tickets', null],
      ['acme', 'tickets'],
    ]);
    expect(exported.manifest.excluded).toEqual(
      expect.arrayContaining(['source_releases', 'variant_override_revisions', 'revision_history']),
    );

    const restored = await restoreProjectBackup({
      organizationId: orgB.id,
      bytes: exported.bytes,
      actor: { userId: null, email: null },
    });
    if (!restored.ok) throw new Error(restored.error);
    const copy = await prisma.variant.findMany({
      where: { projectId: restored.projectId },
      include: {
        parent: { select: { slug: true } },
        glossaryTerms: { orderBy: { sourceTerm: 'asc' } },
        overrides: { include: { key: true }, orderBy: [{ keyId: 'asc' }, { languageCode: 'asc' }] },
      },
      orderBy: { slug: 'asc' },
    });
    expect(copy.map((v) => [v.slug, v.parent?.slug ?? null])).toEqual([
      ['acme', 'tickets'],
      ['legacy', null],
      ['tickets', null],
    ]);
    expect(copy.every((v) => ![tickets.id, acme.id, old.id].includes(v.id))).toBe(true);
    const t = copy.find((v) => v.slug === 'tickets')!;
    const a = copy.find((v) => v.slug === 'acme')!;
    const l = copy.find((v) => v.slug === 'legacy')!;
    expect(a.parentId).toBe(t.id);
    expect(t.terminologyInstruction).toBe('Use ticket instead of issue.');
    expect(l.archivedAt?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(t.glossaryTerms).toMatchObject([
      {
        sourceTerm: 'issue',
        languageCode: 'nl',
        targetTerm: 'ticket',
        kind: 'required',
        notes: 'UI',
      },
    ]);
    expect(a.glossaryTerms).toMatchObject([
      {
        sourceTerm: 'ticket',
        languageCode: null,
        kind: 'forbidden',
        caseSensitive: true,
        enabled: false,
      },
    ]);
    const summarize = (v: typeof t) =>
      v.overrides
        .map((o) => [
          o.key.identifier,
          o.languageCode,
          o.value,
          o.contentStatus,
          o.reviewStatus,
          o.origin,
          o.stale,
        ])
        .sort();
    expect(summarize(t)).toEqual(
      [
        ['issue.open', 'nl', 'Open tickets', 'draft', 'unreviewed', 'ai', true],
        ['issue.title', 'nl', 'Ticket', 'active', 'approved', 'human', false],
      ].sort(),
    );
    expect(summarize(a)).toEqual([
      ['issue.title', 'en', 'Case', 'active', 'rejected', 'import', false],
    ]);
    // Override keys point at the restored project's keys.
    const copyKeyIds = new Set(
      (await prisma.key.findMany({ where: { namespace: { projectId: restored.projectId } } })).map(
        (k) => k.id,
      ),
    );
    expect([...t.overrides, ...a.overrides].every((o) => copyKeyIds.has(o.keyId))).toBe(true);

    // An older backup (1.1.0 / pre-VAR-01) has no variants.json and still restores.
    const older = writeZip(
      entries
        .filter((e) => e.name !== 'variants.json')
        .map((e) => ({ name: e.name, data: e.bytes })),
    );
    const oldRestored = await restoreProjectBackup({
      organizationId: orgB.id,
      bytes: older,
      actor: { userId: null, email: null },
    });
    if (!oldRestored.ok) throw new Error(oldRestored.error);
    expect(oldRestored.counts.keys).toBe(2);
    expect(await prisma.variant.count({ where: { projectId: oldRestored.projectId } })).toBe(0);
  }, 60_000);
});
