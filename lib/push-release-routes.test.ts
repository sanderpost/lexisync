/**
 * SR-03: optional `release` targeting on key-push endpoints (mocked services).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sr: any = {
  assertOpenRelease: vi.fn(),
  attachKeysToReleaseAndNewerOpen: vi.fn(),
};
const syncLib: any = { applySyncBatch: vi.fn() };
const rev: any = { ensureKey: vi.fn(), writeTranslationValue: vi.fn() };
const authState: any = { org: null };

vi.mock('@/lib/source-releases', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/source-releases')>();
  return {
    ...actual,
    assertOpenRelease: (...a: unknown[]) => sr.assertOpenRelease(...a),
    attachKeysToReleaseAndNewerOpen: (...a: unknown[]) => sr.attachKeysToReleaseAndNewerOpen(...a),
  };
});

const prismaMock: any = {
  project: { findFirst: vi.fn(), findUnique: vi.fn() },
  key: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  namespace: { upsert: vi.fn(), findFirst: vi.fn() },
  projectLanguage: { upsert: vi.fn() },
  translation: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: prismaMock }));

vi.mock('@/lib/auth', () => ({
  requireOrgFromApiKey: async () => authState.org,
  hasScope: () => true,
}));
vi.mock('@/lib/access', () => ({
  accessForKey: () => ({ can: () => true }),
  forbidden: () => Response.json({ error: 'Forbidden' }, { status: 403 }),
}));
vi.mock('@/lib/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sync')>();
  return {
    ...actual,
    applySyncBatch: (...a: unknown[]) => syncLib.applySyncBatch(...a),
    applySyncKeyMeta: async () => 0,
  };
});
vi.mock('@/lib/revisions', () => ({
  ensureKey: (...a: unknown[]) => rev.ensureKey(...a),
  writeTranslationValue: (...a: unknown[]) => rev.writeTranslationValue(...a),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/lib/write-limits', () => ({ checkWriteBudget: async () => null }));
vi.mock('@/lib/catalog', () => ({
  buildWorkingNamespace: vi.fn(),
  getPublishedNamespace: vi.fn(),
}));
vi.mock('@/lib/api', () => ({
  authenticateRequest: async () => ({ org: { id: 'o1' } }),
  requireProject: async () => ({ id: 'p1', referenceLng: 'en' }),
  corsPreflight: () => new Response(null, { status: 204 }),
  apiRoleGate: () => null,
  apiOk: (data: unknown, init?: { status?: number }) =>
    Response.json(data, { status: init?.status ?? 200 }),
  apiError: (code: string, message: string, status = 400, extra?: Record<string, unknown>) =>
    Response.json({ error: { code, message, ...extra } }, { status }),
}));

const syncRoute = await import('@/app/api/sync/route');
const translationsRoute = await import('@/app/api/translations/route');
const missingRoute = await import('@/app/api/v1/projects/[projectId]/missing/route');
const keysRoute = await import('@/app/api/v1/projects/[projectId]/keys/route');
const v1TranslationsRoute = await import('@/app/api/v1/projects/[projectId]/translations/route');
const { SourceReleaseError } = await import('@/lib/source-releases');

const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const post = (url: string, body: unknown, method = 'POST') =>
  new Request('http://x' + url, { method, body: JSON.stringify(body) });

const frozen = () => new SourceReleaseError('release_not_open', 'Release "2.14.0" is frozen', 409);
const unknown = () => new SourceReleaseError('not_found', 'Release "9.9.9" not found', 404);

beforeEach(() => {
  vi.clearAllMocks();
  authState.org = { id: 'o1', legacyKey: true };
  prismaMock.project.findFirst.mockResolvedValue({ id: 'p1', referenceLng: 'en' });
  prismaMock.namespace.upsert.mockResolvedValue({ id: 'ns1' });
  prismaMock.projectLanguage.upsert.mockResolvedValue({});
  prismaMock.key.findFirst.mockResolvedValue({ id: 'k1' });
  prismaMock.key.findMany.mockResolvedValue([]);
  prismaMock.translation.findUnique.mockResolvedValue(null);
  prismaMock.translation.findUniqueOrThrow.mockResolvedValue({ id: 't1', value: 'v' });
  rev.ensureKey.mockImplementation(async (_p: string, _ns: string, id: string) => ({
    keyId: 'id_' + id,
  }));
  rev.writeTranslationValue.mockResolvedValue({
    translationId: 't1',
    changed: true,
    revisionId: 'rv',
    revision: 1,
    sourceRevisionId: null,
    staleMarked: 0,
  });
  syncLib.applySyncBatch.mockResolvedValue({
    created: 1,
    updated: 0,
    total: 1,
    revisions: 1,
    staleMarked: 0,
    keyIds: ['id_hello'],
  });
  sr.assertOpenRelease.mockResolvedValue({ id: 'r', status: 'open' });
  sr.attachKeysToReleaseAndNewerOpen.mockResolvedValue({
    release: '2.15.0',
    releases: ['2.15.0', '2.16.0'],
    keyCount: 1,
    added: 2,
  });
});

type Ep = {
  name: string;
  call: (release?: unknown, query?: string) => Promise<Response>;
  mutations: () => unknown[];
  expectKeyIds: string[];
  legacy: boolean;
  okStatus: number;
};

const endpoints: Ep[] = [
  {
    name: 'POST /api/sync',
    call: (release, query) =>
      syncRoute.POST(
        post('/api/sync' + (query ?? ''), {
          projectId: 'p1',
          languageCode: 'en',
          data: { common: { hello: 'Hi' } },
          ...(release !== undefined ? { release } : {}),
        }),
      ),
    mutations: () => syncLib.applySyncBatch.mock.calls,
    expectKeyIds: ['id_hello'],
    legacy: true,
    okStatus: 200,
  },
  {
    name: 'POST /api/translations',
    call: (release, query) =>
      translationsRoute.POST(
        post('/api/translations' + (query ?? ''), {
          projectId: 'p1',
          namespace: 'common',
          identifier: 'hello',
          languageCode: 'en',
          value: 'Hi',
          ...(release !== undefined ? { release } : {}),
        }),
      ),
    mutations: () => [...rev.ensureKey.mock.calls, ...prismaMock.projectLanguage.upsert.mock.calls],
    expectKeyIds: ['id_hello'],
    legacy: true,
    okStatus: 200,
  },
  {
    name: 'POST /api/v1/projects/:id/missing',
    call: (release, query) =>
      missingRoute.POST(
        post('/api/v1/projects/p1/missing' + (query ?? ''), {
          namespace: 'common',
          keys: ['hello'],
          ...(release !== undefined ? { release } : {}),
        }),
        ctx,
      ),
    mutations: () => [...rev.ensureKey.mock.calls, ...prismaMock.namespace.upsert.mock.calls],
    expectKeyIds: ['id_hello'],
    legacy: false,
    okStatus: 200,
  },
  {
    name: 'POST /api/v1/projects/:id/keys',
    call: (release, query) =>
      keysRoute.POST(
        post('/api/v1/projects/p1/keys' + (query ?? ''), {
          namespace: 'common',
          keys: ['hello'],
          ...(release !== undefined ? { release } : {}),
        }),
        ctx,
      ),
    mutations: () => [
      ...prismaMock.key.create.mock.calls,
      ...prismaMock.namespace.upsert.mock.calls,
    ],
    expectKeyIds: ['id_hello'],
    legacy: false,
    okStatus: 201,
  },
  {
    name: 'PUT /api/v1/projects/:id/translations',
    call: (release, query) =>
      v1TranslationsRoute.PUT(
        post(
          '/api/v1/projects/p1/translations' + (query ?? ''),
          {
            namespace: 'common',
            entries: { hello: 'Hi' },
            ...(release !== undefined ? { release } : {}),
          },
          'PUT',
        ),
        ctx,
      ),
    mutations: () => [...rev.ensureKey.mock.calls, ...prismaMock.namespace.upsert.mock.calls],
    expectKeyIds: ['id_hello'],
    legacy: false,
    okStatus: 200,
  },
];

prismaMock.key.create.mockImplementation(async ({ data }: any) => ({
  id: 'id_' + data.identifier,
}));

for (const ep of endpoints) {
  describe(ep.name + ' release targeting (SR-03)', () => {
    it('omitting release keeps existing behavior', async () => {
      const r = await ep.call();
      expect(r.status).toBe(ep.okStatus);
      const body = await r.json();
      expect(body.release).toBeUndefined();
      expect(sr.assertOpenRelease).not.toHaveBeenCalled();
      expect(sr.attachKeysToReleaseAndNewerOpen).not.toHaveBeenCalled();
      expect(ep.mutations().length).toBeGreaterThan(0);
    });

    it('empty release is treated as omitted', async () => {
      const r = await ep.call('');
      expect(r.status).toBe(ep.okStatus);
      expect(sr.assertOpenRelease).not.toHaveBeenCalled();
    });

    it('open release attaches keys to it and newer open releases', async () => {
      const r = await ep.call('2.15.0');
      expect(r.status).toBe(ep.okStatus);
      expect(sr.assertOpenRelease).toHaveBeenCalledWith('p1', '2.15.0');
      expect(sr.attachKeysToReleaseAndNewerOpen).toHaveBeenCalledWith(
        'p1',
        '2.15.0',
        ep.expectKeyIds,
      );
      const body = await r.json();
      expect(body.release).toBe('2.15.0');
      expect(body.releaseTargets).toEqual(['2.15.0', '2.16.0']);
    });

    it('accepts release via query param', async () => {
      const r = await ep.call(undefined, '?release=2.15.0');
      expect(r.status).toBe(ep.okStatus);
      expect(sr.attachKeysToReleaseAndNewerOpen).toHaveBeenCalledWith(
        'p1',
        '2.15.0',
        ep.expectKeyIds,
      );
    });

    it('frozen release returns 409 without mutating keys', async () => {
      sr.assertOpenRelease.mockRejectedValue(frozen());
      const r = await ep.call('2.14.0');
      expect(r.status).toBe(409);
      expect(ep.mutations()).toHaveLength(0);
      expect(sr.attachKeysToReleaseAndNewerOpen).not.toHaveBeenCalled();
      const body = await r.json();
      if (ep.legacy) expect(body.code).toBe('release_not_open');
      else expect(body.error.code).toBe('release_not_open');
    });

    it('unknown release returns 404 without mutating keys', async () => {
      sr.assertOpenRelease.mockRejectedValue(unknown());
      const r = await ep.call('9.9.9');
      expect(r.status).toBe(404);
      expect(ep.mutations()).toHaveLength(0);
    });

    it('invalid release name returns 400 without mutating keys', async () => {
      const r = await ep.call('latest');
      expect(r.status).toBe(400);
      expect(ep.mutations()).toHaveLength(0);
      expect(sr.assertOpenRelease).not.toHaveBeenCalled();
    });
  });
}
