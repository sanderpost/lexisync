/**
 * ED-6: sidebar counts, server-side filters and qualityStatusSummaryFast
 * agree on the same data. A small in-memory Prisma evaluates the where
 * clauses the routes build.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const data = {
  namespaces: [] as Row[],
  keys: [] as Row[],
  translations: [] as Row[],
  issues: [] as Row[],
  comments: [] as Row[],
  languages: [] as Row[],
};

function matchValue(v: any, cond: any): boolean {
  if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
    if ('not' in cond) return cond.not === null ? v !== null && v !== undefined : v !== cond.not;
    if ('in' in cond) return cond.in.includes(v);
    if ('contains' in cond) return String(v).includes(cond.contains);
    throw new Error(`op ${JSON.stringify(cond)}`);
  }
  return v === cond;
}
function matchTranslation(t: Row, w: any): boolean {
  return Object.entries(w).every(([k, c]) => {
    if (k === 'AND') return (c as any[]).every((x) => matchTranslation(t, x));
    if (k === 'OR') return (c as any[]).some((x) => matchTranslation(t, x));
    if (k === 'key')
      return matchKey(
        data.keys.find((x) => x.id === t.keyId)!,
        c,
      );
    return matchValue(t[k], c);
  });
}
function matchKey(key: Row, w: any): boolean {
  return Object.entries(w ?? {}).every(([k, c]: [string, any]) => {
    if (k === 'AND') return (c as any[]).every((x) => matchKey(key, x));
    if (k === 'OR') return (c as any[]).some((x) => matchKey(key, x));
    if (k === 'namespace') {
      const ns = data.namespaces.find((n) => n.id === key.namespaceId)!;
      return Object.entries(c).every(([f, v]) => matchValue(ns[f], v));
    }
    const rel =
      k === 'translations'
        ? data.translations
        : k === 'qualityIssues'
          ? data.issues
          : k === 'comments'
            ? data.comments
            : null;
    if (rel) {
      const mine = rel.filter((r) => r.keyId === key.id);
      if (c.some) return mine.some((r) => matchTranslation(r, c.some));
      if (c.none) return !mine.some((r) => matchTranslation(r, c.none));
      throw new Error('rel op');
    }
    return matchValue(key[k], c);
  });
}
const keysWhere = (w: any) => data.keys.filter((k) => matchKey(k, w));

const db = {
  membership: { findUnique: async () => ({ role: 'owner', languages: [] }) },
  project: {
    findFirst: vi.fn(async () => ({
      id: 'p1',
      name: 'P',
      referenceLng: 'en',
      languages: data.languages,
      namespaces: data.namespaces,
    })),
    findUniqueOrThrow: vi.fn(async () => ({ id: 'p1', referenceLng: 'en' })),
  },
  projectLanguage: {
    findMany: vi.fn(async () => data.languages),
    upsert: vi.fn(),
  },
  key: {
    count: vi.fn(async ({ where }: any) => keysWhere(where).length),
    groupBy: vi.fn(async () =>
      data.namespaces.map((n) => ({
        namespaceId: n.id,
        _count: { _all: data.keys.filter((k) => k.namespaceId === n.id).length },
      })),
    ),
    findMany: vi.fn(async ({ where, cursor, skip, take, select }: any) => {
      let rows = keysWhere(where).sort((a, b) =>
        a.identifier === b.identifier
          ? a.id.localeCompare(b.id)
          : a.identifier.localeCompare(b.identifier),
      );
      if (cursor) rows = rows.slice(rows.findIndex((r) => r.id === cursor.id) + (skip ?? 0));
      if (take) rows = rows.slice(0, take);
      return rows.map((k) => {
        const tw = select?.translations?.where ?? {};
        return {
          ...k,
          tags: k.tags ?? [],
          namespace: { name: data.namespaces.find((n) => n.id === k.namespaceId)!.name },
          translations: data.translations.filter(
            (t) => t.keyId === k.id && matchTranslation(t, tw),
          ),
          comments: data.comments.filter(
            (c) => c.keyId === k.id && matchTranslation(c, select?.comments?.where ?? {}),
          ),
        };
      });
    }),
  },
  translation: {
    count: vi.fn(
      async ({ where }: any) =>
        data.translations.filter((t) =>
          where.NOT
            ? t.contentStatus !== where.NOT.contentStatus
            : t.contentStatus === where.contentStatus,
        ).length,
    ),
    findMany: vi.fn(async ({ where }: any) =>
      data.translations
        .filter((t) => matchTranslation(t, where))
        .map((t) => ({ ...t, key: { id: t.keyId, identifier: t.keyId } })),
    ),
  },
};

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: 'o1', isLoggedIn: true, userId: 'u1' }),
}));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: async () => null }));

function seed() {
  data.namespaces = [
    { id: 'n1', name: 'common', projectId: 'p1' },
    { id: 'n2', name: 'errors', projectId: 'p1' },
  ];
  data.languages = ['en', 'nl', 'de'].map((code) => ({
    code,
    name: code,
    isSource: code === 'en',
  }));
  data.keys = Array.from({ length: 12 }, (_, i) => ({
    id: `k${String(i).padStart(2, '0')}`,
    identifier: `key.${String(i).padStart(2, '0')}`,
    namespaceId: i % 3 === 0 ? 'n2' : 'n1',
    maxLength: i % 4 === 0 ? 5 : null,
    description: null,
  }));
  const t = (keyId: string, languageCode: string, value: string, extra: Row = {}) =>
    data.translations.push({
      keyId,
      languageCode,
      value,
      stale: false,
      reviewStatus: 'unreviewed',
      origin: 'human',
      contentStatus: 'active',
      currentRevisionId: null,
      basedOnSourceRevisionId: null,
      approvedRevisionId: null,
      ...extra,
    });
  data.translations = [];
  data.keys.forEach((k, i) => {
    t(k.id, 'en', i === 11 ? '' : `Source ${i}`, { origin: 'sync' });
    if (i % 5 === 4) return; // no nl row
    const nlExtra: Row =
      i % 6 === 0
        ? { reviewStatus: 'approved' }
        : i % 6 === 1
          ? { contentStatus: 'draft' }
          : i % 6 === 2
            ? { reviewStatus: 'approved', stale: true }
            : i % 6 === 3
              ? { origin: 'ai' }
              : i % 6 === 5
                ? { origin: 'reference' }
                : {};
    t(k.id, 'nl', i === 7 ? '' : `Waarde ${i} lang genoeg`, nlExtra);
    if (i % 2 === 0)
      t(k.id, 'de', `Wert ${i}`, i === 2 ? { stale: true } : { reviewStatus: 'rejected' });
  });
  data.issues = [
    { keyId: 'k03', languageCode: 'nl', status: 'open', code: 'placeholder_mismatch' },
    { keyId: 'k05', languageCode: 'nl', status: 'resolved', code: 'placeholder_mismatch' },
    { keyId: 'k08', languageCode: 'nl', status: 'open', code: 'stale_target' },
  ];
  // ED-17: k01 key-level open, k02 nl open (twice), k03 nl resolved, k04 de open.
  data.comments = [
    { keyId: 'k01', languageCode: null, resolvedAt: null },
    { keyId: 'k02', languageCode: 'nl', resolvedAt: null },
    { keyId: 'k02', languageCode: 'nl', resolvedAt: null },
    { keyId: 'k03', languageCode: 'nl', resolvedAt: new Date() },
    { keyId: 'k04', languageCode: 'de', resolvedAt: null },
  ];
}

const get = (path: string) => new Request(`http://x${path}`);

beforeEach(() => {
  vi.clearAllMocks();
  seed();
});

async function counts(language: string) {
  const { GET } = await import('./status/route');
  const res = await GET(get(`/api/catalog/status?projectId=p1&language=${language}`));
  expect(res.status).toBe(200);
  return res.json();
}

async function filteredIds(
  query: string,
): Promise<{ ids: string[]; total: number; langs: Set<string> }> {
  const { GET } = await import('./route');
  const ids: string[] = [];
  const langs = new Set<string>();
  let cursor = '';
  let total = 0;
  for (let i = 0; i < 20; i++) {
    const res = await GET(
      get(
        `/api/catalog?projectId=p1&limit=2&include=all&${query}${cursor ? `&cursor=${cursor}` : ''}`,
      ),
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    total = body.page.total;
    for (const ns of body.namespaces)
      for (const k of ns.keys) {
        ids.push(k.id);
        Object.keys(k.translations).forEach((l) => langs.add(l));
      }
    if (!body.page.nextCursor) break;
    cursor = body.page.nextCursor;
  }
  return { ids, total, langs };
}

describe('ED-6 status counts and filters', () => {
  it('sidebar counts match qualityStatusSummaryFast for the same project', async () => {
    const { qualityStatusSummaryFast } = await import('@/lib/quality');
    const summary = await qualityStatusSummaryFast('p1');
    for (const lang of ['en', 'nl', 'de']) {
      const c = await counts(lang);
      const s = summary.languages.find((l) => l.language === lang)!;
      expect(c.totalKeys).toBe(12);
      // Untranslated = keys without a filled value (missing rows + empty rows).
      expect(c.statuses.untranslated).toBe(c.totalKeys - s.filled);
      expect(c.flags.stale).toBe(s.stale);
      // The four statuses partition the keys.
      const sum = Object.values(c.statuses as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(sum).toBe(c.totalKeys);
      // Unapproved (summary) = needs review minus stale-but-approved, plus empty/draft unapproved rows.
      const rows = data.translations.filter((t) => t.languageCode === lang);
      const unapprovedFilledActive = rows.filter(
        (t) =>
          t.value &&
          t.contentStatus !== 'draft' &&
          t.reviewStatus !== 'approved' &&
          t.origin !== 'reference',
      ).length;
      const staleApproved = rows.filter(
        (t) =>
          t.value &&
          t.contentStatus !== 'draft' &&
          t.stale &&
          (t.reviewStatus === 'approved' || t.origin === 'reference'),
      ).length;
      if (lang !== 'en') {
        expect(c.statuses.needs_review).toBe(unapprovedFilledActive + staleApproved);
        expect(s.unapproved).toBeGreaterThanOrEqual(unapprovedFilledActive);
      }
      expect(c.progress[lang]).toEqual({
        translated: s.filled,
        reviewed: c.statuses.reviewed,
        toReview: c.statuses.needs_review,
      });
    }
  });

  it('known numbers for nl', async () => {
    const c = await counts('nl');
    expect(c.statuses).toEqual({ untranslated: 3, draft: 1, needs_review: 4, reviewed: 4 });
    expect(c.flags).toEqual({
      stale: 2,
      issues: 1,
      over_length: 2,
      ai: 1,
      duplicate: 0,
      comments: 2,
    });
  });

  it('ED-14: a plural group is one progress unit, translated only with all required forms', async () => {
    const before = await counts('nl');
    expect(before.units).toBe(before.totalKeys);
    // common: n_one + n_other (nl both filled, de only _one), n_few for pl-style extra.
    data.keys.push(
      { id: 'p1', identifier: 'n_one', namespaceId: 'n1', maxLength: null, description: null },
      { id: 'p2', identifier: 'n_other', namespaceId: 'n1', maxLength: null, description: null },
      { id: 'p3', identifier: 'n_few', namespaceId: 'n1', maxLength: null, description: null },
    );
    const t = (keyId: string, languageCode: string, value: string, extra: Row = {}) =>
      data.translations.push({
        keyId,
        languageCode,
        value,
        stale: false,
        reviewStatus: 'approved',
        origin: 'human',
        contentStatus: 'active',
        currentRevisionId: null,
        basedOnSourceRevisionId: null,
        approvedRevisionId: null,
        ...extra,
      });
    t('p1', 'en', 'one');
    t('p2', 'en', 'other');
    t('p1', 'nl', 'een');
    t('p2', 'nl', 'meer', { reviewStatus: 'unreviewed' });
    t('p1', 'de', 'eins');
    const c = await counts('nl');
    // 3 member keys become 1 unit.
    expect(c.units).toBe(before.totalKeys + 1);
    expect(c.totalKeys).toBe(before.totalKeys + 3);
    // nl: one + other filled (few is not required for nl) → translated; other unreviewed.
    expect(c.progress.nl).toEqual({
      translated: before.progress.nl.translated + 1,
      reviewed: before.progress.nl.reviewed,
      // The new unreviewed _other form is one more key in the review queue.
      toReview: before.progress.nl.toReview + 1,
    });
    // de: _other missing → not translated, even though _one is.
    expect(c.progress.de.translated).toBe(before.progress.de.translated);
  });

  it('ED-P1: project-wide published vs draft counts', async () => {
    const c = await counts('nl');
    const draft = data.translations.filter((t) => t.contentStatus === 'draft').length;
    expect(draft).toBeGreaterThan(0);
    expect(c.publish).toMatchObject({ published: data.translations.length - draft, draft });
  });

  it('every status and flag filter returns exactly its count, across cursor pages, with all languages', async () => {
    const c = await counts('nl');
    for (const s of ['untranslated', 'draft', 'needs_review', 'reviewed']) {
      const r = await filteredIds(`status=${s}&language=nl`);
      expect(r.ids.length).toBe(c.statuses[s]);
      expect(r.total).toBe(c.statuses[s]);
      expect(new Set(r.ids).size).toBe(r.ids.length);
    }
    for (const f of ['stale', 'issues', 'over_length', 'ai']) {
      const r = await filteredIds(`flags=${f}&language=nl`);
      expect(r.ids.length).toBe(c.flags[f]);
    }
    const all = await filteredIds('status=needs_review&language=nl');
    expect([...all.langs].sort()).toEqual(['de', 'en', 'nl']);
  });

  it('filters combine with AND', async () => {
    const both = await filteredIds('status=needs_review&flags=ai&language=nl');
    const ai = await filteredIds('flags=ai&language=nl');
    const nr = await filteredIds('status=needs_review&language=nl');
    expect(both.ids).toEqual(ai.ids.filter((id) => nr.ids.includes(id)));
    expect(both.ids.length).toBeGreaterThan(0);
  });

  it('flags need a language; counts need projectId and language; unknown projects 404', async () => {
    const { GET } = await import('./route');
    expect((await GET(get('/api/catalog?projectId=p1&flags=stale'))).status).toBe(400);
    const s = await import('./status/route');
    expect((await s.GET(get('/api/catalog/status?projectId=p1'))).status).toBe(400);
    db.project.findFirst.mockResolvedValueOnce(null as any);
    expect((await s.GET(get('/api/catalog/status?projectId=p1&language=nl'))).status).toBe(404);
    db.project.findFirst.mockRejectedValueOnce(new Error('db'));
    expect((await s.GET(get('/api/catalog/status?projectId=p1&language=nl'))).status).toBe(500);
  });

  it('namespace scoping and the source language', async () => {
    const { GET } = await import('./status/route');
    const res = await GET(get('/api/catalog/status?projectId=p1&language=en&namespace=errors'));
    const body = await res.json();
    expect(body.totalKeys).toBe(4);
    expect(body.statuses.needs_review).toBe(0);
  });

  it('ED-11 select=pairs: every matching key (no paging) with its filled languages', async () => {
    const { GET } = await import('./route');
    const paged = await filteredIds('status=needs_review&language=nl');
    const res = await GET(
      get('/api/catalog?projectId=p1&limit=2&select=pairs&status=needs_review&language=nl'),
    );
    const body = await res.json();
    expect(body.total).toBe(paged.total);
    expect(body.truncated).toBe(false);
    expect(body.keys.map((k: any) => k.id)).toEqual(paged.ids);
    const k07 = (await (await GET(get('/api/catalog?projectId=p1&select=pairs&q=key.07'))).json())
      .keys[0];
    // nl is empty for key 07, so only en counts as filled.
    expect(k07).toEqual({ id: 'k07', filled: ['en'] });
  });

  it('ED-12 duplicate source: flag filter, counts and group sizes across namespaces', async () => {
    // key.01 (common) and key.03 (errors) share a source after normalisation.
    data.translations.find((t) => t.keyId === 'k01' && t.languageCode === 'en')!.value =
      'Same thing';
    data.translations.find((t) => t.keyId === 'k03' && t.languageCode === 'en')!.value =
      '  same   THING';
    const dup = await filteredIds('flags=duplicate&language=nl');
    expect(dup.ids).toEqual(['k01', 'k03']);
    expect((await counts('nl')).flags.duplicate).toBe(2);
    const { GET } = await import('./route');
    const body = await (await GET(get('/api/catalog?projectId=p1&limit=50&dups=1'))).json();
    const sizes = Object.fromEntries(
      body.namespaces.flatMap((n: any) => n.keys.map((k: any) => [k.id, k.duplicates])),
    );
    expect(sizes.k01).toBe(2);
    expect(sizes.k03).toBe(2);
    expect(sizes.k02).toBe(0);
    // Without dups=1 the field is absent (other consumers unchanged).
    const plain = await (await GET(get('/api/catalog?projectId=p1&limit=1'))).json();
    expect('duplicates' in plain.namespaces[0].keys[0]).toBe(false);
  });

  it('ED-17: open comments flag (key-level or this language) and openComments per key', async () => {
    expect((await counts('de')).flags.comments).toBe(2);
    const { ids } = await filteredIds('/api/catalog?projectId=p1&language=nl&flags=comments');
    expect(ids).toEqual(['k01', 'k02']);
    const { GET } = await import('./route');
    const body = await (await GET(get('/api/catalog?projectId=p1&limit=200'))).json();
    const byId = Object.fromEntries(
      body.namespaces.flatMap((n: any) => n.keys).map((k: any) => [k.id, k.openComments]),
    );
    expect(byId.k01).toEqual({ '': 1 });
    expect(byId.k02).toEqual({ nl: 2 });
    expect(byId.k03).toBeUndefined();
    expect(byId.k04).toEqual({ de: 1 });
  });

  it('UX-02: status=incomplete returns needs_review + draft + untranslated keys', async () => {
    for (const lang of ['nl', 'de', 'en']) {
      const c = await counts(lang);
      const inc = await filteredIds(`status=incomplete&language=${lang}`);
      const parts = await Promise.all(
        ['needs_review', 'draft', 'untranslated'].map((s) =>
          filteredIds(`status=${s}&language=${lang}&limit=100`),
        ),
      );
      const union = new Set(parts.flatMap((p) => p.ids));
      expect(new Set(inc.ids)).toEqual(union);
      expect(inc.total).toBe(c.statuses.needs_review + c.statuses.draft + c.statuses.untranslated);
      const reviewed = await filteredIds(`status=reviewed&language=${lang}`);
      expect(inc.ids.some((id) => reviewed.ids.includes(id))).toBe(false);
    }
    const legacy = await filteredIds('status=missing&language=nl');
    const untranslated = await filteredIds('status=untranslated&language=nl');
    expect(legacy.ids).toEqual(untranslated.ids);
  });
});
