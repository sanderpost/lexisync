/**
 * VAR-03: Variant CDN routes (published, latest, preview) and proxy.ts CDN-host rewrites.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type VariantRow = {
  id: string;
  projectId: string;
  slug: string;
  parentId: string | null;
  archivedAt: Date | null;
};

const hits: { projectId: string; version: string; variantSlug: string }[] = [];

const db: {
  projects: Record<string, { id: string; referenceLng: string; languages: any[] }>;
  releases: { id: string; projectId: string; name: string; status: string }[];
  releaseKeys: { releaseId: string; keyId: string }[];
  variants: VariantRow[];
  namespaces: { id: string; projectId: string; name: string }[];
  keys: { id: string; identifier: string; namespaceId: string }[];
  translations: { keyId: string; languageCode: string; value: string; contentStatus: string }[];
  overrides: {
    variantId: string;
    keyId: string;
    languageCode: string;
    value: string;
    contentStatus: string;
  }[];
  catalogs: {
    projectId: string;
    version: string;
    variantSlug: string;
    languageCode: string;
    namespace: string;
    data: Record<string, string>;
    contentHash: string;
  }[];
} = {
  projects: {},
  releases: [],
  releaseKeys: [],
  variants: [],
  namespaces: [],
  keys: [],
  translations: [],
  overrides: [],
  catalogs: [],
};

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return { ...actual, rateLimit: async () => ({ ok: true, remaining: 42 }) };
});

vi.mock('@/lib/prisma', () => ({
  default: {
    project: {
      findUnique: async ({ where }: any) => db.projects[where.id] ?? null,
    },
    sourceRelease: {
      findUnique: async ({ where }: any) => {
        const { projectId, name } = where.projectId_name;
        return db.releases.find((r) => r.projectId === projectId && r.name === name) ?? null;
      },
    },
    variant: {
      findUnique: async ({ where }: any) => {
        const { projectId, slug } = where.projectId_slug;
        const v = db.variants.find((x) => x.projectId === projectId && x.slug === slug);
        if (!v) return null;
        const parent = v.parentId ? (db.variants.find((p) => p.id === v.parentId) ?? null) : null;
        return { ...v, parent };
      },
    },
    namespace: {
      findFirst: async ({ where }: any) =>
        db.namespaces.find((n) => n.projectId === where.projectId && n.name === where.name) ?? null,
    },
    translation: {
      findMany: async ({ where }: any) => {
        const keyWhere = where.key ?? {};
        return db.translations
          .filter((t) => t.languageCode === where.languageCode)
          .map((t) => ({ ...t, key: db.keys.find((k) => k.id === t.keyId)! }))
          .filter((t) => t.key && t.key.namespaceId === keyWhere.namespaceId)
          .filter((t) => {
            const some = keyWhere.sourceReleaseKeys?.some;
            if (!some) return true;
            return db.releaseKeys.some(
              (rk) => rk.releaseId === some.releaseId && rk.keyId === t.keyId,
            );
          });
      },
    },
    variantOverride: {
      findMany: async ({ where }: any) => {
        const vIds = new Set<string>(where.variantId?.in ?? []);
        const kIds = new Set<string>(where.keyId?.in ?? []);
        return db.overrides.filter(
          (o) =>
            vIds.has(o.variantId) &&
            kIds.has(o.keyId) &&
            o.languageCode === where.languageCode &&
            (!where.contentStatus || o.contentStatus === where.contentStatus),
        );
      },
    },
    publishedCatalog: {
      findUnique: async ({ where }: any) => {
        const k = where.projectId_version_variantSlug_languageCode_namespace;
        return (
          db.catalogs.find(
            (c) =>
              c.projectId === k.projectId &&
              c.version === k.version &&
              c.variantSlug === k.variantSlug &&
              c.languageCode === k.languageCode &&
              c.namespace === k.namespace,
          ) ?? null
        );
      },
      findMany: async ({ where }: any) => {
        const rows = db.catalogs.filter(
          (c) =>
            c.projectId === where.projectId &&
            c.version === where.version &&
            c.variantSlug === where.variantSlug,
        );
        const seen = new Set<string>();
        return rows.filter((r) => {
          if (seen.has(r.languageCode)) return false;
          seen.add(r.languageCode);
          return true;
        });
      },
    },
    cdnDownloadDaily: {
      upsert: async ({ create }: any) => {
        hits.push({
          projectId: create.projectId,
          version: create.version,
          variantSlug: create.variantSlug,
        });
        return {};
      },
    },
  },
}));

const apiVarSlice =
  await import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/[lng]/[ns]/route');
const apiVarLang =
  await import('@/app/api/cdn/[projectId]/[version]/variants/[variantSlug]/languages/route');
const apiPrevVarSlice =
  await import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/[lng]/[ns]/route');
const apiPrevVarLang =
  await import('@/app/api/cdn/[projectId]/[version]/preview/variants/[variantSlug]/languages/route');
const edgeVarSlice =
  await import('@/app/cdn/[projectId]/[version]/variants/[variantSlug]/[lng]/[ns]/route');
const edgeVarLang =
  await import('@/app/cdn/[projectId]/[version]/variants/[variantSlug]/languages/route');
const edgePrevVarSlice =
  await import('@/app/cdn/[projectId]/[version]/preview/variants/[variantSlug]/[lng]/[ns]/route');
const edgePrevVarLang =
  await import('@/app/cdn/[projectId]/[version]/preview/variants/[variantSlug]/languages/route');
const { proxy } = await import('@/proxy');

function seed() {
  hits.length = 0;
  db.projects = {
    p1: {
      id: 'p1',
      referenceLng: 'en',
      languages: [
        { code: 'en', name: 'English', isSource: true },
        { code: 'nl', name: 'Dutch', isSource: false },
      ],
    },
  };
  db.releases = [
    { id: 'r14', projectId: 'p1', name: '2.14.0', status: 'frozen' },
    { id: 'r15', projectId: 'p1', name: '2.15.0', status: 'open' },
    { id: 'r13', projectId: 'p1', name: '2.13.0', status: 'archived' },
  ];
  db.variants = [
    { id: 'v-tickets', projectId: 'p1', slug: 'tickets', parentId: null, archivedAt: null },
    { id: 'v-acme', projectId: 'p1', slug: 'acme', parentId: 'v-tickets', archivedAt: null },
    {
      id: 'v-old',
      projectId: 'p1',
      slug: 'old-var',
      parentId: null,
      archivedAt: new Date('2026-01-01T00:00:00Z'),
    },
  ];
  db.namespaces = [{ id: 'ns1', projectId: 'p1', name: 'common' }];
  db.keys = [
    { id: 'k1', identifier: 'order', namespaceId: 'ns1' },
    { id: 'k2', identifier: 'title', namespaceId: 'ns1' },
    { id: 'k3', identifier: 'only15', namespaceId: 'ns1' },
  ];
  db.releaseKeys = [
    { releaseId: 'r14', keyId: 'k1' },
    { releaseId: 'r14', keyId: 'k2' },
    { releaseId: 'r15', keyId: 'k1' },
    { releaseId: 'r15', keyId: 'k2' },
    { releaseId: 'r15', keyId: 'k3' },
  ];
  db.translations = [
    { keyId: 'k1', languageCode: 'en', value: 'Order', contentStatus: 'active' },
    { keyId: 'k2', languageCode: 'en', value: 'Base Title', contentStatus: 'active' },
    { keyId: 'k3', languageCode: 'en', value: 'Only 15', contentStatus: 'active' },
  ];
  db.overrides = [
    {
      variantId: 'v-tickets',
      keyId: 'k1',
      languageCode: 'en',
      value: 'Ticket',
      contentStatus: 'active',
    },
    {
      variantId: 'v-tickets',
      keyId: 'k2',
      languageCode: 'en',
      value: 'Tickets Title',
      contentStatus: 'active',
    },
    {
      variantId: 'v-acme',
      keyId: 'k2',
      languageCode: 'en',
      value: 'Acme Title',
      contentStatus: 'active',
    },
    {
      variantId: 'v-acme',
      keyId: 'k3',
      languageCode: 'en',
      value: 'Acme Draft 15',
      contentStatus: 'draft',
    },
  ];
  db.catalogs = [
    {
      projectId: 'p1',
      version: '2.14.0',
      variantSlug: 'acme',
      languageCode: 'en',
      namespace: 'common',
      data: { order: 'Ticket', title: 'Acme Title' },
      contentHash: 'hash-acme-en',
    },
    {
      projectId: 'p1',
      version: '2.14.0',
      variantSlug: 'old-var',
      languageCode: 'en',
      namespace: 'common',
      data: { order: 'Old' },
      contentHash: 'hash-old',
    },
  ];
}

describe('VAR-03 variant CDN routes', () => {
  beforeEach(seed);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('serves published variant bundle with ETag, 304, CORS, and records CdnDownloadDaily with variantSlug', async () => {
    const res = await apiVarSlice.GET(
      new Request('http://test/api/cdn/p1/2.14.0/variants/acme/en/common.json'),
      {
        params: Promise.resolve({
          projectId: 'p1',
          version: '2.14.0',
          variantSlug: 'acme',
          lng: 'en',
          ns: 'common.json',
        }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: 'Ticket', title: 'Acme Title' });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('etag')).toBe('"hash-acme-en"');
    expect(hits).toEqual([{ projectId: 'p1', version: '2.14.0', variantSlug: 'acme' }]);

    const notMod = await apiVarSlice.GET(
      new Request('http://test/api/cdn/p1/2.14.0/variants/acme/en/common', {
        headers: { 'if-none-match': '"hash-acme-en"' },
      }),
      {
        params: Promise.resolve({
          projectId: 'p1',
          version: '2.14.0',
          variantSlug: 'acme',
          lng: 'en',
          ns: 'common',
        }),
      },
    );
    expect(notMod.status).toBe(304);
  });

  it('returns 404 for unknown or archived variant even if catalog row exists', async () => {
    const unknown = await apiVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.14.0',
        variantSlug: 'nope',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(unknown.status).toBe(404);

    const archived = await apiVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.14.0',
        variantSlug: 'old-var',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(archived.status).toBe(404);
    expect(hits).toEqual([]);
  });

  it('serves published variant languages and 404 for archived/unknown variant', async () => {
    const res = await apiVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId: 'p1', version: '2.14.0', variantSlug: 'acme' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.variantSlug).toBe('acme');
    expect(body.languages).toEqual([{ code: 'en', name: 'English', isSource: true }]);

    const arch = await apiVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId: 'p1', version: '2.14.0', variantSlug: 'old-var' }),
    });
    expect(arch.status).toBe(404);
  });

  it('serves release preview variant with child -> parent -> Base precedence, excluding drafts and out-of-release keys', async () => {
    const res14 = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.14.0',
        variantSlug: 'acme',
        lng: 'en',
        ns: 'common.json',
      }),
    });
    expect(res14.status).toBe(200);
    expect(await res14.json()).toEqual({ order: 'Ticket', title: 'Acme Title' });
    expect(res14.headers.get('cache-control')).toContain('max-age=30');
    expect(hits).toEqual([{ projectId: 'p1', version: 'preview:2.14.0', variantSlug: 'acme' }]);

    const res15 = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.15.0',
        variantSlug: 'acme',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(res15.status).toBe(200);
    // k3 has a draft override on acme -> excluded, falls back to Base "Only 15"
    expect(await res15.json()).toEqual({
      order: 'Ticket',
      title: 'Acme Title',
      only15: 'Only 15',
    });

    // Archived release or archived variant -> 404
    const archRel = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.13.0',
        variantSlug: 'acme',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(archRel.status).toBe(404);

    const archVar = await apiPrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.15.0',
        variantSlug: 'old-var',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(archVar.status).toBe(404);

    const prevLang = await apiPrevVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId: 'p1', version: '2.15.0', variantSlug: 'acme' }),
    });
    expect(prevLang.status).toBe(200);
    const prevLangBody = await prevLang.json();
    expect(prevLangBody.variantSlug).toBe('acme');
    expect(prevLangBody.languages.map((l: any) => l.code)).toEqual(['en', 'nl']);
  });

  it('edge routes validate unsafe segments and proxy cleanly', async () => {
    const bad = await edgeVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.14.0',
        variantSlug: '../etc',
        lng: 'en',
        ns: 'common',
      }),
    });
    expect(bad.status).toBe(400);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ order: 'Ticket' }), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"h1"' },
        }),
    );

    const ok = await edgeVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.14.0',
        variantSlug: 'tickets',
        lng: 'en',
        ns: 'common.json',
      }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('etag')).toBe('"h1"');
    expect(fetchSpy.mock.calls[0][0]).toContain('/api/cdn/p1/2.14.0/variants/tickets/en/common');

    const okLang = await edgeVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId: 'p1', version: '2.14.0', variantSlug: 'tickets' }),
    });
    expect(okLang.status).toBe(200);

    const okPrev = await edgePrevVarSlice.GET(new Request('http://test/'), {
      params: Promise.resolve({
        projectId: 'p1',
        version: '2.15.0',
        variantSlug: 'tickets',
        lng: 'en',
        ns: 'common.json',
      }),
    });
    expect(okPrev.status).toBe(200);

    const okPrevLang = await edgePrevVarLang.GET(new Request('http://test/'), {
      params: Promise.resolve({ projectId: 'p1', version: '2.15.0', variantSlug: 'tickets' }),
    });
    expect(okPrevLang.status).toBe(200);
  });

  it('proxy.ts rewrites dedicated CDN-host variant and preview-variant paths', () => {
    const cdnReq = (p: string) =>
      new NextRequest(`https://cdn.lexisync.app${p}`, { headers: { host: 'cdn.lexisync.app' } });

    const r1 = proxy(cdnReq('/p1/2.14.0/variants/acme/en/common.json'));
    expect(r1.headers.get('x-middleware-rewrite')).toBe(
      'https://cdn.lexisync.app/cdn/p1/2.14.0/variants/acme/en/common',
    );

    const r2 = proxy(cdnReq('/p1/2.14.0/variants/acme/languages'));
    expect(r2.headers.get('x-middleware-rewrite')).toBe(
      'https://cdn.lexisync.app/cdn/p1/2.14.0/variants/acme/languages',
    );

    const r3 = proxy(cdnReq('/p1/2.15.0/preview/variants/acme/nl/common.json'));
    expect(r3.headers.get('x-middleware-rewrite')).toBe(
      'https://cdn.lexisync.app/cdn/p1/2.15.0/preview/variants/acme/nl/common',
    );

    const r4 = proxy(cdnReq('/p1/2.15.0/preview/variants/acme/languages'));
    expect(r4.headers.get('x-middleware-rewrite')).toBe(
      'https://cdn.lexisync.app/cdn/p1/2.15.0/preview/variants/acme/languages',
    );

    // Existing non-variant rewrites still work identically
    const rBase = proxy(cdnReq('/p1/2.14.0/en/common.json'));
    expect(rBase.headers.get('x-middleware-rewrite')).toBe(
      'https://cdn.lexisync.app/cdn/p1/2.14.0/en/common',
    );
  });
});
