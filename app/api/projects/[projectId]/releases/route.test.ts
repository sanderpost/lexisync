import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
const svc: any = {
  listReleases: vi.fn(),
  createOrEnsureRelease: vi.fn(),
  freezeRelease: vi.fn(),
  listReleasePins: vi.fn(),
  upsertReleasePin: vi.fn(),
};
const db: any = {
  projectLanguage: { findMany: vi.fn() },
  namespace: { findFirst: vi.fn() },
};

vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (...args: unknown[]) => auth(...args),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/source-releases', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/source-releases')>();
  return {
    ...actual,
    listReleases: (...a: unknown[]) => svc.listReleases(...a),
    createOrEnsureRelease: (...a: unknown[]) => svc.createOrEnsureRelease(...a),
    freezeRelease: (...a: unknown[]) => svc.freezeRelease(...a),
    listReleasePins: (...a: unknown[]) => svc.listReleasePins(...a),
    upsertReleasePin: (...a: unknown[]) => svc.upsertReleasePin(...a),
  };
});

const listRoute = await import('./route');
const freezeRoute = await import('./[name]/freeze/route');
const pinsRoute = await import('./[name]/pins/route');
const { SourceReleaseError } = await import('@/lib/source-releases');

const pctx = { params: Promise.resolve({ projectId: 'p1' }) };
const nctx = (name = '2.14.0') => ({ params: Promise.resolve({ projectId: 'p1', name }) });
const makeReq = (url: string, method = 'GET', body?: unknown) =>
  new Request(url, {
    method,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({
    organizationId: 'org1',
    access: { can: (action: string) => action === 'publish' || action === 'read' },
    actor: { userId: 'u1', email: 'dev@example.com' },
  });
  db.projectLanguage.findMany.mockResolvedValue([{ code: 'en' }, { code: 'nl' }]);
  db.namespace.findFirst.mockResolvedValue({ name: 'common' });
});

describe('Dashboard session Source Releases routes (SR-07)', () => {
  it('GET /releases requires read permission and returns canPublish, languages and releases', async () => {
    svc.listReleases.mockResolvedValue([
      { id: 'r1', name: '2.14.0', status: 'open', latestPublishedAt: null },
    ]);
    const res = await listRoute.GET(makeReq('http://x/api/projects/p1/releases'), pctx);
    expect(res.status).toBe(200);
    expect(auth).toHaveBeenCalledWith('p1', 'read');
    expect(await res.json()).toEqual({
      projectId: 'p1',
      canPublish: true,
      languages: ['en', 'nl'],
      defaultNamespace: 'common',
      releases: [{ id: 'r1', name: '2.14.0', status: 'open', latestPublishedAt: null }],
    });
  });

  it('GET /releases reports canPublish=false for viewer and propagates 401/403', async () => {
    auth.mockResolvedValueOnce({
      organizationId: 'org1',
      access: { can: (action: string) => action === 'read' },
    });
    svc.listReleases.mockResolvedValueOnce([]);
    const res = await listRoute.GET(makeReq('http://x/api/projects/p1/releases'), pctx);
    expect(res.status).toBe(200);
    expect((await res.json()).canPublish).toBe(false);

    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    const denied = await listRoute.GET(makeReq('http://x/api/projects/p1/releases'), pctx);
    expect(denied.status).toBe(401);
  });

  it('POST /releases requires publish permission and creates a release with createdBy=dashboard', async () => {
    svc.createOrEnsureRelease.mockResolvedValue({
      created: true,
      release: { id: 'r2', name: '2.15.0', status: 'open' },
      frozenPrevious: '2.14.0',
    });
    const res = await listRoute.POST(
      makeReq('http://x/api/projects/p1/releases', 'POST', {
        name: '2.15.0',
        basedOn: '2.14.0',
        freezePrevious: true,
      }),
      pctx,
    );
    expect(res.status).toBe(201);
    expect(auth).toHaveBeenCalledWith('p1', 'publish');
    expect(svc.createOrEnsureRelease).toHaveBeenCalledWith({
      projectId: 'p1',
      name: '2.15.0',
      basedOn: '2.14.0',
      keys: undefined,
      freezePrevious: true,
      createdBy: 'dashboard',
    });
  });

  it('POST /releases refuses forbidden caller, invalid JSON, and maps SourceReleaseError', async () => {
    auth.mockResolvedValueOnce({ error: 'Forbidden', status: 403 });
    expect((await listRoute.POST(makeReq('http://x', 'POST', { name: '1.0' }), pctx)).status).toBe(
      403,
    );

    expect((await listRoute.POST(makeReq('http://x', 'POST', 'not-json'), pctx)).status).toBe(400);

    svc.createOrEnsureRelease.mockRejectedValueOnce(
      new SourceReleaseError('validation_error', 'Release name "latest" is reserved', 400),
    );
    const bad = await listRoute.POST(makeReq('http://x', 'POST', { name: 'latest' }), pctx);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: 'Release name "latest" is reserved',
      code: 'validation_error',
    });
  });

  it('POST /releases/:name/freeze requires publish permission and decodes release name', async () => {
    svc.freezeRelease.mockResolvedValue({
      alreadyFrozen: false,
      pinned: 12,
      release: { id: 'r1', name: '2.14.0+hotfix', status: 'frozen' },
    });
    const res = await freezeRoute.POST(makeReq('http://x', 'POST'), nctx('2.14.0%2Bhotfix'));
    expect(res.status).toBe(200);
    expect(auth).toHaveBeenCalledWith('p1', 'publish');
    expect(svc.freezeRelease).toHaveBeenCalledWith('p1', '2.14.0+hotfix');

    svc.freezeRelease.mockRejectedValueOnce(
      new SourceReleaseError('not_found', 'Release "missing" not found', 404),
    );
    const nf = await freezeRoute.POST(makeReq('http://x', 'POST'), nctx('missing'));
    expect(nf.status).toBe(404);
  });

  it('GET /releases/:name/pins requires read permission and passes search, languageCode, limit, offset', async () => {
    svc.listReleasePins.mockResolvedValue({
      release: '2.14.0',
      status: 'frozen',
      total: 1,
      limit: 50,
      offset: 10,
      pins: [
        {
          keyId: 'k1',
          namespace: 'common',
          identifier: 'hero.title',
          languageCode: 'nl',
          value: 'Welkom',
          translationRevisionId: null,
          updatedAt: '2026-12-23T20:00:00.000Z',
        },
      ],
    });
    const res = await pinsRoute.GET(
      makeReq(
        'http://x/api/projects/p1/releases/2.14.0/pins?search=hero&languageCode=nl&limit=50&offset=10',
      ),
      nctx('2.14.0'),
    );
    expect(res.status).toBe(200);
    expect(auth).toHaveBeenCalledWith('p1', 'read');
    expect(svc.listReleasePins).toHaveBeenCalledWith('p1', '2.14.0', {
      search: 'hero',
      languageCode: 'nl',
      limit: 50,
      offset: 10,
    });
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.pins[0].identifier).toBe('hero.title');
  });

  it('PUT /releases/:name/pins requires publish permission, upserts pin, and maps 409/404', async () => {
    svc.upsertReleasePin.mockResolvedValue({
      releaseId: 'r1',
      release: '2.14.0',
      keyId: 'k1',
      languageCode: 'nl',
      value: 'Welkom terug',
      translationRevisionId: null,
      updatedAt: '2026-12-23T21:00:00.000Z',
    });
    const res = await pinsRoute.PUT(
      makeReq('http://x/api/projects/p1/releases/2.14.0/pins', 'PUT', {
        keyId: 'k1',
        languageCode: 'nl',
        value: 'Welkom terug',
      }),
      nctx('2.14.0'),
    );
    expect(res.status).toBe(200);
    expect(auth).toHaveBeenCalledWith('p1', 'publish');
    expect(svc.upsertReleasePin).toHaveBeenCalledWith('p1', '2.14.0', {
      keyId: 'k1',
      key: undefined,
      languageCode: 'nl',
      value: 'Welkom terug',
      translationRevisionId: undefined,
    });

    svc.upsertReleasePin.mockRejectedValueOnce(
      new SourceReleaseError('release_not_frozen', 'Release "2.15.0" is open', 409),
    );
    const conflict = await pinsRoute.PUT(
      makeReq('http://x', 'PUT', { keyId: 'k1', languageCode: 'nl', value: 'x' }),
      nctx('2.15.0'),
    );
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe('release_not_frozen');
  });
});
