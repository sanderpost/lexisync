import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  project: { findUnique: vi.fn() },
  variant: { findUnique: vi.fn(), findMany: vi.fn() },
  variantOverride: { findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  translation: { findMany: vi.fn() },
  key: { findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const q = await import('./variant-quality');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('markVariantOverridesStaleOnBaseEdit', () => {
  it('returns immediately on partial Prisma mocks without variant delegates', async () => {
    expect(
      await q.markVariantOverridesStaleOnBaseEdit(
        {},
        { projectId: 'p', keyId: 'k', languageCode: 'nl', isSourceLanguage: false },
      ),
    ).toBe(0);
    expect(
      await q.markVariantOverridesStaleOnBaseEdit(
        { variant: {} },
        { projectId: 'p', keyId: 'k', languageCode: 'nl', isSourceLanguage: false },
      ),
    ).toBe(0);
  });

  it('fast path: no non-archived variants means no override query', async () => {
    const variant = { findMany: vi.fn(async () => []) };
    const variantOverride = { updateMany: vi.fn() };
    const n = await q.markVariantOverridesStaleOnBaseEdit(
      { variant, variantOverride },
      { projectId: 'p', keyId: 'k', languageCode: 'nl', isSourceLanguage: true },
    );
    expect(n).toBe(0);
    expect(variant.findMany).toHaveBeenCalledWith({
      where: { projectId: 'p', archivedAt: null },
      select: { id: true },
    });
    expect(variantOverride.updateMany).not.toHaveBeenCalled();
  });

  it('target edit marks only (keyId, languageCode); source edit marks all languages', async () => {
    const variant = { findMany: vi.fn(async () => [{ id: 'v1' }, { id: 'v2' }]) };
    const variantOverride = { updateMany: vi.fn(async () => ({ count: 2 })) };
    await q.markVariantOverridesStaleOnBaseEdit(
      { variant, variantOverride },
      { projectId: 'p', keyId: 'k', languageCode: 'nl', isSourceLanguage: false },
    );
    expect(variantOverride.updateMany).toHaveBeenCalledWith({
      where: {
        variantId: { in: ['v1', 'v2'] },
        stale: false,
        OR: [{ keyId: 'k', languageCode: 'nl' }],
      },
      data: { stale: true },
    });

    variantOverride.updateMany.mockClear();
    await q.markVariantOverridesStaleOnBaseEdit(
      { variant, variantOverride },
      { projectId: 'p', keyId: 'k', languageCode: 'en', isSourceLanguage: true },
    );
    expect(variantOverride.updateMany).toHaveBeenCalledTimes(1);
    expect(variantOverride.updateMany).toHaveBeenCalledWith({
      where: { variantId: { in: ['v1', 'v2'] }, keyId: { in: ['k'] }, stale: false },
      data: { stale: true },
    });
  });

  it('batch helper merges edits and never throws on db errors', async () => {
    const variant = { findMany: vi.fn(async () => [{ id: 'v1' }]) };
    const variantOverride = { updateMany: vi.fn(async () => ({ count: 1 })) };
    const n = await q.markVariantOverridesStaleForBaseEdits({ variant, variantOverride }, 'p', [
      { keyId: 'k1', languageCode: 'en', isSourceLanguage: true },
      { keyId: 'k1', languageCode: 'nl', isSourceLanguage: false },
      { keyId: 'k2', languageCode: 'de', isSourceLanguage: false },
    ]);
    expect(n).toBe(2);
    // k1/nl is subsumed by the source edit of k1.
    expect(variantOverride.updateMany).toHaveBeenLastCalledWith({
      where: {
        variantId: { in: ['v1'] },
        stale: false,
        OR: [{ keyId: 'k2', languageCode: 'de' }],
      },
      data: { stale: true },
    });

    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    variant.findMany.mockRejectedValueOnce(new Error('boom'));
    expect(
      await q.markVariantOverridesStaleForBaseEdits({ variant, variantOverride }, 'p', [
        { keyId: 'k', languageCode: 'nl', isSourceLanguage: false },
      ]),
    ).toBe(0);
    spy.mockRestore();
  });
});

describe('evaluateVariantQuality', () => {
  const term = (sourceTerm: string, extra: Record<string, unknown> = {}) => ({
    id: 't-' + sourceTerm,
    sourceTerm,
    languageCode: null,
    targetTerm: null,
    kind: 'preferred',
    caseSensitive: false,
    enabled: true,
    ...extra,
  });

  function setup(opts: { parent?: boolean } = {}) {
    db.project.findUnique.mockResolvedValue({
      id: 'p',
      referenceLng: 'en',
      languages: [{ code: 'nl' }, { code: 'de' }],
    });
    db.variant.findUnique.mockResolvedValue({
      id: 'v-child',
      projectId: 'p',
      slug: 'acme',
      glossaryTerms: [term('Task')],
      parent: opts.parent
        ? { id: 'v-parent', archivedAt: null, glossaryTerms: [term('Ticket')] }
        : null,
    });
    db.variantOverride.findMany.mockImplementation(async (args: any) => {
      if (args.where.stale === true) {
        return [
          {
            id: 'o1',
            keyId: 'k1',
            languageCode: 'nl',
            value: 'x',
            contentStatus: 'active',
            reviewStatus: 'unreviewed',
            basedOnBaseRevisionId: 'r1',
            key: { identifier: 'a', namespace: { name: 'common' } },
          },
        ];
      }
      if (args.where.variantId === 'v-parent') return [{ keyId: 'k2', languageCode: 'nl' }];
      return [
        { keyId: 'k2', languageCode: 'de' },
        { keyId: 'k1', languageCode: 'nl' },
      ];
    });
    db.variantOverride.count.mockResolvedValue(3);
    db.translation.findMany.mockResolvedValue([]);
    db.key.findMany.mockResolvedValue([
      {
        id: 'k1',
        identifier: 'a',
        namespace: { name: 'common' },
        translations: [{ value: 'Open tasks' }],
      },
      {
        id: 'k2',
        identifier: 'b',
        namespace: { name: 'common' },
        translations: [{ value: 'New ticket' }],
      },
      {
        id: 'k3',
        identifier: 'c',
        namespace: { name: 'common' },
        translations: [{ value: 'Hello world' }],
      },
    ]);
  }

  it('reports stale, missing (inflection-aware) and draft counts for a root variant', async () => {
    setup();
    const r = await q.evaluateVariantQuality('p', 'v-child');
    expect(r.summary).toEqual({ staleCount: 1, missingCount: 2, draftCount: 3 });
    expect(r.staleOverrides[0]).toMatchObject({
      id: 'o1',
      namespace: 'common',
      kind: 'variant_stale',
    });
    expect(r.missingOverrides.map((m) => m.keyId + ':' + m.languageCode)).toEqual([
      'k1:de',
      'k1:en',
    ]);
    expect(r.missingOverrides[0]).toMatchObject({
      matchedTerms: ['Task'],
      kind: 'variant_missing_override',
    });
  });

  it('child variants inherit parent glossary terms and active parent overrides cover pairs', async () => {
    setup({ parent: true });
    const r = await q.evaluateVariantQuality('p', 'v-child');
    // k1 matches "tasks"; k2 matches parent term "Ticket" -> k2 nl covered by active parent override, k2 de covered by own override, k1 nl by own override.
    expect(r.missingOverrides.map((m) => m.keyId + ':' + m.languageCode)).toEqual([
      'k1:de',
      'k1:en',
      'k2:en',
    ]);
  });

  it('filters by languageCode and 404s for a variant of another project', async () => {
    setup();
    const r = await q.evaluateVariantQuality('p', 'v-child', { languageCode: 'nl' });
    expect(r.languageCode).toBe('nl');
    expect(r.missingOverrides).toEqual([]);
    const rc = await q.evaluateVariantQuality('p', 'v-child', { languageCode: 'de' });
    expect(rc.missingOverrides.map((m) => m.keyId + ':' + m.languageCode)).toEqual(['k1:de']);

    db.variant.findUnique.mockResolvedValueOnce({
      id: 'x',
      projectId: 'other',
      glossaryTerms: [],
      parent: null,
    });
    await expect(q.evaluateVariantQuality('p', 'x')).rejects.toMatchObject({ status: 404 });
  });

  it('evaluateVariantQualityBySlug 404s on unknown slug', async () => {
    db.variant.findUnique.mockResolvedValueOnce(null);
    await expect(q.evaluateVariantQualityBySlug('p', 'nope')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });
});
