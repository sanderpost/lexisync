import { beforeEach, describe, expect, it, vi } from 'vitest';

const api: any = { authenticateRequest: vi.fn(), requireProject: vi.fn() };
const svc: any = {
  listReleases: vi.fn(),
  createOrEnsureRelease: vi.fn(),
  getReleaseDetail: vi.fn(),
  freezeRelease: vi.fn(),
  addKeysToRelease: vi.fn(),
  upsertReleasePin: vi.fn(),
};
const rl: any = { rateLimit: vi.fn() };

vi.mock('@/lib/api', () => ({
  authenticateRequest: (...a: unknown[]) => api.authenticateRequest(...a),
  requireProject: (...a: unknown[]) => api.requireProject(...a),
  corsPreflight: () => new Response(null, { status: 204 }),
  apiOk: (data: unknown, init?: { status?: number }) =>
    Response.json(data, { status: init?.status ?? 200 }),
  apiError: (code: string, message: string, status = 400, extra?: Record<string, unknown>) =>
    Response.json({ error: { code, message, ...extra } }, { status }),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: (...a: unknown[]) => rl.rateLimit(...a) }));
vi.mock('@/lib/source-releases', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/source-releases')>();
  return {
    ...actual,
    listReleases: (...a: unknown[]) => svc.listReleases(...a),
    createOrEnsureRelease: (...a: unknown[]) => svc.createOrEnsureRelease(...a),
    getReleaseDetail: (...a: unknown[]) => svc.getReleaseDetail(...a),
    freezeRelease: (...a: unknown[]) => svc.freezeRelease(...a),
    addKeysToRelease: (...a: unknown[]) => svc.addKeysToRelease(...a),
    upsertReleasePin: (...a: unknown[]) => svc.upsertReleasePin(...a),
  };
});

const list = await import('./route');
const detail = await import('./[name]/route');
const freeze = await import('./[name]/freeze/route');
const keys = await import('./[name]/keys/route');
const pins = await import('./[name]/pins/route');
const { SourceReleaseError, validateReleaseName } = await import('@/lib/source-releases');
const http = await import('@/lib/source-releases-http');

const pctx = { params: Promise.resolve({ projectId: 'p1' }) };
const nctx = (name = '1.0.0') => ({ params: Promise.resolve({ projectId: 'p1', name }) });
const req = (method: string, body?: unknown) =>
  new Request('http://x/api', {
    method,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  api.authenticateRequest.mockResolvedValue({ org: { id: 'o1' } });
  api.requireProject.mockResolvedValue({ id: 'p1' });
  rl.rateLimit.mockResolvedValue({ ok: true });
});

describe('release name validation', () => {
  it('rejects reserved and unsafe names, accepts version tags', () => {
    for (const n of ['latest', 'current', 'immutable', 'variants', 'preview']) {
      expect(() => validateReleaseName(n)).toThrow(/reserved/);
    }
    expect(() => validateReleaseName('a/b')).toThrow(SourceReleaseError);
    expect(() => validateReleaseName('')).toThrow(SourceReleaseError);
    expect(validateReleaseName('2.14.0')).toBe('2.14.0');
  });
});

describe('http helpers', () => {
  it('parses key selectors and decodes names', () => {
    expect(http.parseKeySelectors(undefined)).toBeUndefined();
    expect(http.parseKeySelectors([' k1 ', { namespace: 'common', identifier: 'a' }])).toEqual([
      'k1',
      { namespace: 'common', identifier: 'a' },
    ]);
    expect(http.parseKeySelectors('k1')).toBeNull();
    expect(http.parseKeySelectors([1])).toBeNull();
    expect(http.parseKeySelectors([''])).toBeNull();
    expect(http.decodeReleaseName('2.14.0%2Bbuild')).toBe('2.14.0+build');
    expect(http.decodeReleaseName('%E0%A4%A')).toBe('%E0%A4%A');
  });

  it('rethrows non-service errors', () => {
    expect(() => http.releaseErrorResponse(new Error('boom'))).toThrow('boom');
  });
});

describe('GET/POST /releases', () => {
  it('lists releases with read auth', async () => {
    svc.listReleases.mockResolvedValue([{ name: '1.0.0' }]);
    const r = await list.GET(req('GET'), pctx);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ projectId: 'p1', releases: [{ name: '1.0.0' }] });
    expect(api.authenticateRequest).toHaveBeenCalledWith(expect.anything(), 'read');
  });

  it('returns auth errors and 404 for foreign projects', async () => {
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 401 }) });
    expect((await list.GET(req('GET'), pctx)).status).toBe(401);
    api.requireProject.mockResolvedValueOnce(null);
    expect((await list.POST(req('POST', { name: 'x' }), pctx)).status).toBe(404);
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 403 }) });
    expect((await list.POST(req('POST', { name: 'x' }), pctx)).status).toBe(403);
  });

  it('creates (201) and ensures (200) releases, passing publish action', async () => {
    svc.createOrEnsureRelease.mockResolvedValueOnce({ created: true, release: { name: '1.0.0' } });
    let r = await list.POST(
      req('POST', {
        name: '1.0.0',
        keys: [{ namespace: 'common', identifier: 'a' }],
        createdBy: 'cli',
      }),
      pctx,
    );
    expect(r.status).toBe(201);
    expect(api.authenticateRequest).toHaveBeenCalledWith(expect.anything(), 'write', 'publish');
    expect(svc.createOrEnsureRelease).toHaveBeenCalledWith({
      projectId: 'p1',
      name: '1.0.0',
      basedOn: null,
      keys: [{ namespace: 'common', identifier: 'a' }],
      freezePrevious: undefined,
      createdBy: 'cli',
    });

    svc.createOrEnsureRelease.mockResolvedValueOnce({ created: false, release: { name: '1.0.0' } });
    r = await list.POST(
      req('POST', { name: '1.0.0', basedOn: '0.9', freezePrevious: false }),
      pctx,
    );
    expect(r.status).toBe(200);
    expect(svc.createOrEnsureRelease.mock.calls[1][0]).toMatchObject({
      basedOn: '0.9',
      freezePrevious: false,
      createdBy: 'api',
    });
  });

  it('validates the body and maps rate limits and service errors', async () => {
    expect((await list.POST(req('POST', '{bad'), pctx)).status).toBe(400);
    expect((await list.POST(req('POST', {}), pctx)).status).toBe(400);
    expect((await list.POST(req('POST', { name: 'x', basedOn: 3 }), pctx)).status).toBe(400);
    expect((await list.POST(req('POST', { name: 'x', freezePrevious: 'no' }), pctx)).status).toBe(
      400,
    );
    expect((await list.POST(req('POST', { name: 'x', keys: 'k' }), pctx)).status).toBe(400);
    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect((await list.POST(req('POST', { name: 'x' }), pctx)).status).toBe(429);

    svc.createOrEnsureRelease.mockRejectedValueOnce(
      new SourceReleaseError('release_not_open', 'frozen', 409),
    );
    const r = await list.POST(req('POST', { name: 'x' }), pctx);
    expect(r.status).toBe(409);
    expect((await r.json()).error.code).toBe('release_not_open');
  });

  it('answers CORS preflight', async () => {
    for (const h of [list, detail, freeze, keys, pins]) {
      expect((await h.OPTIONS()).status).toBe(204);
    }
  });
});

describe('/releases/:name', () => {
  it('returns detail and maps 404', async () => {
    svc.getReleaseDetail.mockResolvedValueOnce({ name: '1.0.0', manifests: [] });
    const r = await detail.GET(req('GET'), nctx());
    expect(await r.json()).toEqual({ projectId: 'p1', release: { name: '1.0.0', manifests: [] } });
    svc.getReleaseDetail.mockRejectedValueOnce(new SourceReleaseError('not_found', 'nope', 404));
    expect((await detail.GET(req('GET'), nctx('nope'))).status).toBe(404);
    api.requireProject.mockResolvedValueOnce(null);
    expect((await detail.GET(req('GET'), nctx())).status).toBe(404);
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 401 }) });
    expect((await detail.GET(req('GET'), nctx())).status).toBe(401);
  });
});

describe('/releases/:name/freeze, /keys, /pins', () => {
  it('freezes (decoding the name) and maps errors', async () => {
    svc.freezeRelease.mockResolvedValueOnce({ changed: true, release: { name: 'a b' } });
    const r = await freeze.POST(req('POST'), nctx('a%20b'));
    expect(r.status).toBe(200);
    expect(svc.freezeRelease).toHaveBeenCalledWith('p1', 'a b');
    svc.freezeRelease.mockRejectedValueOnce(
      new SourceReleaseError('release_archived', 'archived', 409),
    );
    expect((await freeze.POST(req('POST'), nctx())).status).toBe(409);
    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect((await freeze.POST(req('POST'), nctx())).status).toBe(429);
    api.requireProject.mockResolvedValueOnce(null);
    expect((await freeze.POST(req('POST'), nctx())).status).toBe(404);
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 403 }) });
    expect((await freeze.POST(req('POST'), nctx())).status).toBe(403);
  });

  it('adds keys and validates the payload', async () => {
    svc.addKeysToRelease.mockResolvedValueOnce({ added: 1, alreadyPresent: 0, missing: [] });
    const r = await keys.POST(req('POST', { keys: ['k1'] }), nctx());
    expect(r.status).toBe(200);
    expect(svc.addKeysToRelease).toHaveBeenCalledWith('p1', '1.0.0', ['k1']);
    expect((await keys.POST(req('POST', 'x'), nctx())).status).toBe(400);
    expect((await keys.POST(req('POST', { keys: [] }), nctx())).status).toBe(400);
    svc.addKeysToRelease.mockRejectedValueOnce(
      new SourceReleaseError('release_not_open', 'frozen', 409),
    );
    expect((await keys.POST(req('POST', { keys: ['k1'] }), nctx())).status).toBe(409);
    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect((await keys.POST(req('POST', { keys: ['k1'] }), nctx())).status).toBe(429);
    api.requireProject.mockResolvedValueOnce(null);
    expect((await keys.POST(req('POST', { keys: ['k1'] }), nctx())).status).toBe(404);
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 401 }) });
    expect((await keys.POST(req('POST', { keys: ['k1'] }), nctx())).status).toBe(401);
  });

  it('upserts pins and maps errors', async () => {
    svc.upsertReleasePin.mockResolvedValueOnce({ keyId: 'k1', value: 'v' });
    const r = await pins.PUT(
      req('PUT', { keyId: 'k1', languageCode: 'nl', value: 'v', translationRevisionId: 'r1' }),
      nctx(),
    );
    expect(await r.json()).toEqual({ projectId: 'p1', pin: { keyId: 'k1', value: 'v' } });
    expect(svc.upsertReleasePin).toHaveBeenCalledWith('p1', '1.0.0', {
      keyId: 'k1',
      key: undefined,
      languageCode: 'nl',
      value: 'v',
      translationRevisionId: 'r1',
    });
    expect((await pins.PUT(req('PUT', 'x'), nctx())).status).toBe(400);
    svc.upsertReleasePin.mockRejectedValueOnce(
      new SourceReleaseError('release_not_frozen', 'open', 409),
    );
    expect((await pins.PUT(req('PUT', {}), nctx())).status).toBe(409);
    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect((await pins.PUT(req('PUT', {}), nctx())).status).toBe(429);
    api.requireProject.mockResolvedValueOnce(null);
    expect((await pins.PUT(req('PUT', {}), nctx())).status).toBe(404);
    api.authenticateRequest.mockResolvedValueOnce({ error: Response.json({}, { status: 401 }) });
    expect((await pins.PUT(req('PUT', {}), nctx())).status).toBe(401);
  });
});
