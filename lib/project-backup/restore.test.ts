import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeZip } from '@/lib/formats/zip-safe';

const tx: any = {
  project: { create: vi.fn() },
  projectLanguage: { createMany: vi.fn() },
  namespace: { createManyAndReturn: vi.fn() },
  key: { createManyAndReturn: vi.fn() },
  sourceRevision: { createManyAndReturn: vi.fn() },
  translation: { createManyAndReturn: vi.fn() },
  translationRevision: { createMany: vi.fn() },
  $executeRaw: vi.fn(),
  variant: { create: vi.fn() },
  variantGlossaryTerm: { createMany: vi.fn() },
  variantOverride: { createMany: vi.fn() },
};
const db: any = {
  $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  project: { count: vi.fn(), delete: vi.fn() },
  screenshot: { create: vi.fn(), update: vi.fn() },
  keyScreenshot: { createMany: vi.fn() },
  projectLanguage: { count: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));
const audit = vi.fn();
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (...a: unknown[]) => audit(...a) }));
const putScreenshot = vi.fn();
vi.mock('@/lib/screenshot-storage', () => ({
  putScreenshot: (...a: unknown[]) => putScreenshot(...a),
}));
const exchangeGlossary = vi.fn();
const exchangeTm = vi.fn();
vi.mock('@/lib/tm-glossary/glossary-service', () => ({
  exchangeGlossary: (...a: unknown[]) => exchangeGlossary(...a),
}));
vi.mock('@/lib/tm-glossary/tm-service', () => ({
  exchangeTm: (...a: unknown[]) => exchangeTm(...a),
}));

const { restoreProjectBackup, unpackBackup } = await import('./restore');
const { BACKUP_FORMAT } = await import('./format');

// 1x1 PNG
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

function backup(
  over: Record<string, unknown> = {},
  extra: { name: string; data: Uint8Array }[] = [],
) {
  const manifest = {
    format: BACKUP_FORMAT,
    schemaVersion: 1,
    exportedAt: '2026-12-16T08:00:00.000Z',
    project: { name: 'Shop' },
    counts: {},
    screenshots: [
      { id: '1', file: 'screenshots/00001.png', contentType: 'image/png', width: 1, height: 1 },
    ],
    excluded: [],
    ...((over.manifest as object) ?? {}),
  };
  const project = {
    name: 'Shop',
    description: null,
    referenceLng: 'en',
    sourceLanguage: 'en',
    qualityConfig: { placeholders: true },
    autoTranslateConfig: null,
    styleGuide: null,
    reviewQueueThreshold: 5,
    languages: [
      { code: 'en', name: 'English', isSource: true, reviewRequired: null },
      { code: 'nl', name: 'Nederlands', isSource: false, reviewRequired: true },
    ],
    namespaces: ['common'],
    ...((over.project as object) ?? {}),
  };
  const keys = (over.keys as unknown[]) ?? [
    {
      namespace: 'common',
      key: 'cart.title',
      description: 'Cart header',
      maxLength: 20,
      tags: ['cart'],
      translations: [
        {
          language: 'en',
          value: 'Cart',
          contentStatus: 'active',
          reviewStatus: 'unreviewed',
          reviewReason: null,
          origin: 'human',
          stale: false,
        },
        {
          language: 'nl',
          value: 'Winkelwagen',
          contentStatus: 'active',
          reviewStatus: 'approved',
          reviewReason: null,
          origin: 'ai',
          stale: false,
        },
      ],
      screenshots: [{ id: '1', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }],
    },
  ];
  return writeZip([
    { name: 'manifest.json', data: enc(manifest) },
    { name: 'project.json', data: enc(project) },
    { name: 'keys.json', data: enc(keys) },
    {
      name: 'glossary.csv',
      data: new TextEncoder().encode('sourceTerm,languageCode,targetTerm\nCart,nl,Winkelwagen\n'),
    },
    {
      name: 'translation-memory.tmx',
      data: new TextEncoder().encode('<tmx version="1.4"><body/></tmx>'),
    },
    { name: 'screenshots/00001.png', data: PNG },
    ...extra,
  ]);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));
  db.project.count.mockResolvedValue(0);
  db.project.delete.mockResolvedValue({});
  db.key = { count: vi.fn(async () => 0) };
  db.projectLanguage.count.mockResolvedValue(2);
  db.screenshot.create.mockResolvedValue({ id: 'shot-new' });
  tx.project.create.mockResolvedValue({ id: 'new-project' });
  tx.variant.create.mockImplementation(async ({ data }: any) => ({ id: 'variant-' + data.slug }));
  tx.namespace.createManyAndReturn.mockImplementation(async ({ data }: any) =>
    data.map((d: any) => ({ id: `ns-${d.name}`, name: d.name })),
  );
  tx.key.createManyAndReturn.mockImplementation(async ({ data }: any) =>
    data.map((d: any) => ({
      id: `key-${d.identifier}`,
      identifier: d.identifier,
      namespaceId: d.namespaceId,
    })),
  );
  tx.sourceRevision.createManyAndReturn.mockImplementation(async ({ data }: any) =>
    data.map((d: any) => ({ id: `src-${d.keyId}`, keyId: d.keyId })),
  );
  tx.translation.createManyAndReturn.mockImplementation(async ({ data }: any) =>
    data.map((d: any) => ({
      id: `tr-${d.languageCode}`,
      keyId: d.keyId,
      languageCode: d.languageCode,
    })),
  );
  putScreenshot.mockImplementation(async (p: string) => p);
  exchangeGlossary.mockResolvedValue({ created: 1, updated: 0, unmappedLanguages: [] });
  exchangeTm.mockResolvedValue({ created: 2, updated: 0, unmappedLanguages: ['fr'] });
});

const actor = { userId: 'u1', email: 'a@example.com' };

describe('unpack backup (P2-13)', () => {
  it('refuses a newer schema version with a clear message', () => {
    const result = unpackBackup(backup({ manifest: { schemaVersion: 2 } }));
    expect(result).toMatchObject({ ok: false, status: 422, code: 'newer_schema' });
    expect((result as { error: string }).error).toContain('Upgrade LexiSync');
  });

  it('refuses a zip that is not a backup', () => {
    expect(unpackBackup(writeZip([{ name: 'a.json', data: enc({}) }]))).toMatchObject({
      ok: false,
      code: 'invalid_backup',
    });
    expect(unpackBackup(new TextEncoder().encode('not a zip at all, sorry'))).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('refuses a path that leaves the archive (zip slip)', () => {
    const safe = backup({}, [{ name: 'xx/evil.json', data: enc({}) }]);
    const evil = Buffer.from(safe);
    const from = Buffer.from('xx/evil.json');
    const to = Buffer.from('../evil.json');
    let at = evil.indexOf(from);
    while (at !== -1) {
      to.copy(evil, at);
      at = evil.indexOf(from, at + 1);
    }
    expect(unpackBackup(new Uint8Array(evil))).toMatchObject({ ok: false, code: 'zip_slip' });
  });

  it('refuses a duplicate key, a duplicate language and an unknown screenshot link', () => {
    const key = {
      namespace: 'common',
      key: 'a',
      tags: [],
      translations: [],
      screenshots: [],
    };
    expect(unpackBackup(backup({ keys: [key, key] }))).toMatchObject({ code: 'invalid_backup' });
    const twice = {
      ...key,
      translations: [
        { language: 'nl', value: 'x' },
        { language: 'nl', value: 'y' },
      ],
    };
    expect(unpackBackup(backup({ keys: [twice] }))).toMatchObject({ code: 'invalid_backup' });
    const link = { ...key, screenshots: [{ id: '99', rect: null }] };
    expect(unpackBackup(backup({ keys: [link] }))).toMatchObject({ code: 'invalid_backup' });
    const badLang = { ...key, translations: [{ language: '../x', value: 'x' }] };
    expect(unpackBackup(backup({ keys: [badLang] }))).toMatchObject({ code: 'invalid_backup' });
  });

  it('refuses a screenshot that is not an image', () => {
    const zip = backup(
      {
        manifest: { screenshots: [{ id: '1', file: 'screenshots/00002.png' }] },
        keys: [],
      },
      [{ name: 'screenshots/00002.png', data: new TextEncoder().encode('<html></html>') }],
    );
    expect(unpackBackup(zip)).toMatchObject({ ok: false, code: 'invalid_backup' });
    const outside = backup({
      manifest: { screenshots: [{ id: '1', file: 'project.json' }] },
      keys: [],
    });
    expect(unpackBackup(outside)).toMatchObject({ ok: false, code: 'invalid_backup' });
  });

  it('reads a valid backup', () => {
    const result = unpackBackup(backup());
    if ('ok' in result) throw new Error(result.error);
    expect(result.project.name).toBe('Shop');
    expect(result.keys[0].translations).toHaveLength(2);
    expect(result.images.get('1')?.type).toBe('image/png');
  });
});

describe('restore backup (P2-13)', () => {
  it('creates a new project in the caller organization with everything in the backup', async () => {
    const result = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    expect(result).toMatchObject({
      ok: true,
      projectId: 'new-project',
      name: 'Shop',
      counts: { keys: 1, translations: 2, glossaryTerms: 1, tmEntries: 2, screenshots: 1 },
    });
    expect((result as { warnings: string[] }).warnings[0]).toContain('fr');
    const created = tx.project.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      organizationId: 'org9',
      name: 'Shop',
      reviewQueueThreshold: 5,
    });
    expect(tx.projectLanguage.createMany.mock.calls[0][0].data[1]).toMatchObject({
      projectId: 'new-project',
      code: 'nl',
      reviewRequired: true,
    });
    const translations = tx.translation.createManyAndReturn.mock.calls[0][0].data;
    expect(translations[1]).toMatchObject({
      keyId: 'key-cart.title',
      languageCode: 'nl',
      reviewStatus: 'approved',
      origin: 'ai',
      basedOnSourceRevisionId: 'src-key-cart.title',
    });
    const revisions = tx.translationRevision.createMany.mock.calls[0][0].data;
    expect(revisions.every((r: any) => r.revision === 1 && r.origin === 'restore')).toBe(true);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(putScreenshot.mock.calls[0][0]).toBe('_private/screenshots/new-project/shot-new.png');
    expect(db.keyScreenshot.createMany.mock.calls[0][0].data[0]).toMatchObject({
      keyId: 'key-cart.title',
      screenshotId: 'shot-new',
    });
    expect(exchangeGlossary.mock.calls[0][0]).toMatchObject({
      organizationId: 'org9',
      projectId: 'new-project',
      format: 'csv',
      mode: 'import',
    });
    expect(exchangeTm.mock.calls[0][0]).toMatchObject({ projectId: 'new-project', mode: 'import' });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project.backup.restore', actorUserId: 'u1' }),
    );
    expect(db.project.delete).not.toHaveBeenCalled();
  });

  it('uses the given name', async () => {
    const result = await restoreProjectBackup({
      organizationId: 'org9',
      bytes: backup(),
      actor,
      name: '  Shop (copy) ',
    });
    expect(result).toMatchObject({ ok: true, name: 'Shop (copy)' });
  });

  it('writes nothing for an invalid backup', async () => {
    const result = await restoreProjectBackup({
      organizationId: 'org9',
      bytes: backup({ manifest: { schemaVersion: 3 } }),
      actor,
    });
    expect(result).toMatchObject({ ok: false, code: 'newer_schema' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('deletes the new project again when a later step fails', async () => {
    exchangeTm.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    expect(result).toMatchObject({ ok: false, status: 500, code: 'restore_failed' });
    expect(db.project.delete).toHaveBeenCalledWith({ where: { id: 'new-project' } });
  });

  it('respects the key and language limits', async () => {
    vi.stubEnv('LIMIT_MAX_KEYS', '1');
    db.key.count.mockResolvedValue(1);
    const keys = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    vi.unstubAllEnvs();
    expect(keys).toMatchObject({ ok: false, status: 403, code: 'key_limit' });
    vi.stubEnv('LIMIT_MAX_LANGUAGES', '1');
    const langs = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    vi.unstubAllEnvs();
    expect(langs).toMatchObject({ ok: false, status: 403, code: 'language_limit' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('respects the project limit', async () => {
    vi.stubEnv('LIMIT_MAX_PROJECTS', '1');
    db.project.count.mockResolvedValue(1);
    const result = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    vi.unstubAllEnvs();
    expect(result).toMatchObject({ ok: false, status: 403, code: 'project_limit' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('restores an older backup without variants.json and writes no variants', async () => {
    const result = await restoreProjectBackup({ organizationId: 'org9', bytes: backup(), actor });
    expect(result).toMatchObject({ ok: true });
    expect(tx.variant.create).not.toHaveBeenCalled();
  });

  it('restores Content Variants root first, remapping parentId, glossary and overrides (REL-01)', async () => {
    const variants = {
      variants: [
        {
          slug: 'acme',
          name: 'Acme',
          parent: 'tickets',
          glossaryTerms: [],
          overrides: [
            {
              namespace: 'common',
              key: 'cart.title',
              language: 'nl',
              value: 'Mandje',
              contentStatus: 'draft',
              reviewStatus: 'rejected',
              origin: 'ai',
              stale: true,
            },
            { namespace: 'common', key: 'gone', language: 'nl', value: 'x' },
          ],
        },
        {
          slug: 'tickets',
          name: 'Tickets',
          parent: null,
          terminologyInstruction: 'Use ticket.',
          archivedAt: '2026-12-01T00:00:00.000Z',
          glossaryTerms: [
            { sourceTerm: 'issue', languageCode: 'nl', targetTerm: 'ticket', kind: 'required' },
          ],
          overrides: [
            {
              namespace: 'common',
              key: 'cart.title',
              language: 'nl',
              value: 'Ticket',
              contentStatus: 'active',
              reviewStatus: 'approved',
            },
          ],
        },
      ],
    };
    const result = await restoreProjectBackup({
      organizationId: 'org9',
      bytes: backup({}, [{ name: 'variants.json', data: enc(variants) }]),
      actor,
    });
    if (!result.ok) throw new Error(result.error);
    const created = tx.variant.create.mock.calls.map((c: any) => c[0].data);
    expect(created.map((d: any) => [d.slug, d.parentId])).toEqual([
      ['tickets', null],
      ['acme', 'variant-tickets'],
    ]);
    expect(created[0]).toMatchObject({
      projectId: 'new-project',
      terminologyInstruction: 'Use ticket.',
      archivedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    expect(tx.variantGlossaryTerm.createMany.mock.calls[0][0].data[0]).toMatchObject({
      variantId: 'variant-tickets',
      sourceTerm: 'issue',
      kind: 'required',
      enabled: true,
    });
    const overrides = tx.variantOverride.createMany.mock.calls.map((c: any) => c[0].data);
    expect(overrides[0][0]).toMatchObject({
      variantId: 'variant-tickets',
      keyId: 'key-cart.title',
      contentStatus: 'active',
      reviewStatus: 'approved',
      stale: false,
    });
    expect(overrides[1]).toEqual([
      expect.objectContaining({
        variantId: 'variant-acme',
        keyId: 'key-cart.title',
        contentStatus: 'draft',
        reviewStatus: 'rejected',
        origin: 'ai',
        stale: true,
      }),
    ]);
    expect(result.warnings.some((w) => w.includes('content variant acme'))).toBe(true);
    expect(db.project.delete).not.toHaveBeenCalled();
  });

  it('refuses a variants.json whose child names a missing parent', async () => {
    const result = await restoreProjectBackup({
      organizationId: 'org9',
      bytes: backup({}, [
        {
          name: 'variants.json',
          data: enc({ variants: [{ slug: 'acme', name: 'Acme', parent: 'nope' }] }),
        },
      ]),
      actor,
    });
    expect(result).toMatchObject({ ok: false, status: 400, code: 'invalid_backup' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
