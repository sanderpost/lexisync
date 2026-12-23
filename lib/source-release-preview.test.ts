/**
 * SR-05: Source Release CDN preview — working copy scoped to a release's key manifest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Rel = { id: string; projectId: string; name: string; status: string };
const db: {
  projects: Record<string, { id: string; referenceLng: string; languages: any[] }>;
  releases: Rel[];
  releaseKeys: { releaseId: string; keyId: string }[];
  namespaces: { id: string; projectId: string; name: string }[];
  keys: { id: string; identifier: string; namespaceId: string }[];
  translations: { keyId: string; languageCode: string; value: string; contentStatus: string }[];
} = { projects: {}, releases: [], releaseKeys: [], namespaces: [], keys: [], translations: [] };

vi.mock('@/lib/wait-until', () => ({ waitUntil: () => {} }));
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return { ...actual, rateLimit: async () => ({ ok: true, remaining: 10 }) };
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
    cdnDownloadDaily: { upsert: async () => ({}) },
  },
}));

const apiNs = await import('@/app/api/cdn/[projectId]/[version]/preview/[lng]/[ns]/route');
const apiLang = await import('@/app/api/cdn/[projectId]/[version]/preview/languages/route');
const edgeNs = await import('@/app/cdn/[projectId]/[version]/preview/[lng]/[ns]/route');
const edgeLang = await import('@/app/cdn/[projectId]/[version]/preview/languages/route');
const { proxy } = await import('@/proxy');

function seed() {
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
  db.namespaces = [
    { id: 'n1', projectId: 'p1', name: 'common' },
    { id: 'n2', projectId: 'p1', name: 'errors' },
  ];
  db.keys = [
    { id: 'k1', identifier: 'hello', namespaceId: 'n1' },
    { id: 'k2', identifier: 'bye', namespaceId: 'n1' },
    { id: 'k3', identifier: 'new.for.215', namespaceId: 'n1' },
    { id: 'k4', identifier: 'draft.key', namespaceId: 'n1' },
    { id: 'k5', identifier: 'oops', namespaceId: 'n2' },
  ];
  db.releaseKeys = [
    { releaseId: 'r14', keyId: 'k1' },
    { releaseId: 'r14', keyId: 'k2' },
    { releaseId: 'r14', keyId: 'k4' },
    { releaseId: 'r14', keyId: 'k5' },
    { releaseId: 'r15', keyId: 'k1' },
    { releaseId: 'r15', keyId: 'k2' },
    { releaseId: 'r15', keyId: 'k3' },
    { releaseId: 'r15', keyId: 'k4' },
  ];
  db.translations = [
    { keyId: 'k1', languageCode: 'en', value: 'Hello (edited)', contentStatus: 'active' },
    { keyId: 'k2', languageCode: 'en', value: 'Bye', contentStatus: 'active' },
    { keyId: 'k3', languageCode: 'en', value: 'New', contentStatus: 'active' },
    { keyId: 'k4', languageCode: 'en', value: 'Draft', contentStatus: 'draft' },
    { keyId: 'k5', languageCode: 'en', value: 'Oops', contentStatus: 'active' },
  ];
}

beforeEach(() => {
  seed();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      const m = url.pathname.match(
        /^\/api\/cdn\/([^/]+)\/([^/]+)\/preview\/(?:(languages)|([^/]+)\/([^/]+))$/,
      );
      if (!m) return new Response('not found', { status: 404 });
      const [, projectId, version, langs, lng, ns] = m.map((x) =>
        x === undefined ? x : decodeURIComponent(x),
      );
      if (langs) {
        return apiLang.GET(new Request(url), {
          params: Promise.resolve({ projectId, version }),
        });
      }
      return apiNs.GET(new Request(url), {
        params: Promise.resolve({ projectId, version, lng, ns }),
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const nsCtx = (projectId: string, version: string, lng: string, ns: string) => ({
  params: Promise.resolve({ projectId, version, lng, ns }),
});
const langCtx = (projectId: string, version: string) => ({
  params: Promise.resolve({ projectId, version }),
});

describe('SR-05 Node API preview namespace', () => {
  it('scopes an open release to its key manifest and reflects working-copy values', async () => {
    const res = await apiNs.GET(new Request('http://x'), nsCtx('p1', '2.15.0', 'en', 'common'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hello: 'Hello (edited)', bye: 'Bye', 'new.for.215': 'New' });
    expect(res.headers.get('cache-control')).toBe('public, max-age=30, stale-while-revalidate=60');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('frozen release shows only its manifest keys with live working-copy values', async () => {
    db.translations[0].value = 'Hello again';
    const res = await apiNs.GET(new Request('http://x'), nsCtx('p1', '2.14.0', 'en', 'common'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ hello: 'Hello again', bye: 'Bye' });
    expect(body).not.toHaveProperty('new.for.215');
    expect(body).not.toHaveProperty('draft.key');
  });

  it('does not leak keys from other namespaces', async () => {
    const res = await apiNs.GET(new Request('http://x'), nsCtx('p1', '2.15.0', 'en', 'errors'));
    expect(await res.json()).toEqual({});
  });

  it('strips a .json suffix', async () => {
    const res = await apiNs.GET(
      new Request('http://x'),
      nsCtx('p1', '2.15.0', 'en', 'common.json'),
    );
    expect(await res.json()).toHaveProperty('hello');
  });

  it('404 for unknown release, archived release and unknown project', async () => {
    for (const [p, v] of [
      ['p1', '9.9.9'],
      ['p1', '2.13.0'],
      ['nope', '2.15.0'],
    ]) {
      const res = await apiNs.GET(new Request('http://x'), nsCtx(p, v, 'en', 'common'));
      expect(res.status).toBe(404);
    }
  });
});

describe('SR-05 Node API preview languages', () => {
  it('returns project languages in the latest shape', async () => {
    const res = await apiLang.GET(new Request('http://x'), langCtx('p1', '2.14.0'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      projectId: 'p1',
      version: '2.14.0',
      referenceLng: 'en',
      languages: [
        { code: 'en', name: 'English', isSource: true },
        { code: 'nl', name: 'Dutch', isSource: false },
      ],
    });
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=120');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('falls back to the reference language when none are configured', async () => {
    db.projects.p1.languages = [];
    const res = await apiLang.GET(new Request('http://x'), langCtx('p1', '2.15.0'));
    expect((await res.json()).languages).toEqual([{ code: 'en', name: 'en', isSource: true }]);
  });

  it('404 for unknown release, archived release and unknown project', async () => {
    for (const [p, v] of [
      ['p1', '9.9.9'],
      ['p1', '2.13.0'],
      ['nope', '2.15.0'],
    ]) {
      const res = await apiLang.GET(new Request('http://x'), langCtx(p, v));
      expect(res.status).toBe(404);
    }
  });
});

describe('SR-05 edge /cdn preview routes', () => {
  const get = (p: string, v: string, lng: string, ns: string) =>
    edgeNs.GET(new Request('http://x'), nsCtx(p, v, lng, ns));

  it('serves open and frozen releases with latest-style cache + CORS headers', async () => {
    const open = await get('p1', '2.15.0', 'en', 'common');
    expect(open.status).toBe(200);
    expect(await open.json()).toEqual({
      hello: 'Hello (edited)',
      bye: 'Bye',
      'new.for.215': 'New',
    });
    expect(open.headers.get('cache-control')).toBe('public, max-age=30, stale-while-revalidate=60');
    expect(open.headers.get('access-control-allow-origin')).toBe('*');
    expect(open.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS, HEAD');
    expect(open.headers.get('content-type')).toBe('application/json; charset=utf-8');

    const frozen = await get('p1', '2.14.0', 'en', 'common.json');
    expect(frozen.status).toBe(200);
    expect(await frozen.json()).toEqual({ hello: 'Hello (edited)', bye: 'Bye' });
  });

  it('404 for unknown release, archived release and unknown project', async () => {
    expect((await get('p1', '9.9.9', 'en', 'common')).status).toBe(404);
    expect((await get('p1', '2.13.0', 'en', 'common')).status).toBe(404);
    expect((await get('nope', '2.15.0', 'en', 'common')).status).toBe(404);
  });

  it('400 for unsafe path segments', async () => {
    const res = await get('p1', '2.15.0', 'en', '..');
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('OPTIONS returns 204 with CORS headers; HEAD mirrors GET status', async () => {
    const opt = await edgeNs.OPTIONS();
    expect(opt.status).toBe(204);
    expect(opt.headers.get('access-control-allow-origin')).toBe('*');
    const head = await edgeNs.HEAD(
      new Request('http://x', { method: 'HEAD' }),
      nsCtx('p1', '2.15.0', 'en', 'common'),
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it('languages: returns project languages with latest-style headers', async () => {
    const res = await edgeLang.GET(new Request('http://x'), langCtx('p1', '2.15.0'));
    expect(res.status).toBe(200);
    expect((await res.json()).languages.map((l: any) => l.code)).toEqual(['en', 'nl']);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=120');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect((await edgeLang.OPTIONS()).status).toBe(204);
  });

  it('languages: 404 for unknown release, archived release and unknown project', async () => {
    for (const [p, v] of [
      ['p1', '9.9.9'],
      ['p1', '2.13.0'],
      ['nope', '2.15.0'],
    ]) {
      const res = await edgeLang.GET(new Request('http://x'), langCtx(p, v));
      expect(res.status).toBe(404);
    }
  });
});

describe('SR-05 CDN host proxy rewrites', () => {
  const rewrite = (path: string) =>
    proxy(
      new NextRequest('https://cdn.lexisync.app' + path, { headers: { host: 'cdn.lexisync.app' } }),
    ).headers.get('x-middleware-rewrite');

  it('rewrites preview paths on the CDN host', () => {
    expect(rewrite('/p1/2.15.0/preview/en/common.json')).toContain(
      '/cdn/p1/2.15.0/preview/en/common',
    );
    expect(rewrite('/p1/2.15.0/preview/languages')).toContain('/cdn/p1/2.15.0/preview/languages');
  });

  it('keeps existing rewrites unchanged', () => {
    expect(rewrite('/p1/2.15.0/en/common.json')).toMatch(/\/cdn\/p1\/2\.15\.0\/en\/common$/);
    expect(rewrite('/p1/2.15.0/languages')).toMatch(/\/cdn\/p1\/2\.15\.0\/languages$/);
  });
});
