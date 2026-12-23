import { beforeEach, describe, expect, it, vi } from 'vitest';

const api: any = {
  authenticateRequest: vi.fn(),
  requireProject: vi.fn(),
  apiRoleGate: vi.fn(),
};
const svc: any = {
  listVariants: vi.fn(),
  getVariant: vi.fn(),
  createVariant: vi.fn(),
  updateVariant: vi.fn(),
  archiveVariant: vi.fn(),
  deleteVariant: vi.fn(),
  listVariantGlossaryTerms: vi.fn(),
  upsertVariantGlossaryTerm: vi.fn(),
  deleteVariantGlossaryTerm: vi.fn(),
  listVariantOverrides: vi.fn(),
  upsertVariantOverride: vi.fn(),
  deleteVariantOverride: vi.fn(),
  resolveVariantTranslations: vi.fn(),
};
const rl: any = { rateLimit: vi.fn() };

vi.mock('@/lib/api', () => ({
  authenticateRequest: (...a: unknown[]) => api.authenticateRequest(...a),
  requireProject: (...a: unknown[]) => api.requireProject(...a),
  apiRoleGate: (...a: unknown[]) => api.apiRoleGate(...a),
  corsPreflight: () => new Response(null, { status: 204 }),
  apiOk: (data: unknown, init?: { status?: number }) =>
    Response.json(data, { status: init?.status ?? 200 }),
  apiError: (code: string, message: string, status = 400, extra?: Record<string, unknown>) =>
    Response.json({ error: { code, message, ...extra } }, { status }),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: (...a: unknown[]) => rl.rateLimit(...a) }));
vi.mock('@/lib/variants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/variants')>();
  return {
    ...actual,
    listVariants: (...a: unknown[]) => svc.listVariants(...a),
    getVariant: (...a: unknown[]) => svc.getVariant(...a),
    createVariant: (...a: unknown[]) => svc.createVariant(...a),
    updateVariant: (...a: unknown[]) => svc.updateVariant(...a),
    archiveVariant: (...a: unknown[]) => svc.archiveVariant(...a),
    deleteVariant: (...a: unknown[]) => svc.deleteVariant(...a),
    listVariantGlossaryTerms: (...a: unknown[]) => svc.listVariantGlossaryTerms(...a),
    upsertVariantGlossaryTerm: (...a: unknown[]) => svc.upsertVariantGlossaryTerm(...a),
    deleteVariantGlossaryTerm: (...a: unknown[]) => svc.deleteVariantGlossaryTerm(...a),
    listVariantOverrides: (...a: unknown[]) => svc.listVariantOverrides(...a),
    upsertVariantOverride: (...a: unknown[]) => svc.upsertVariantOverride(...a),
    deleteVariantOverride: (...a: unknown[]) => svc.deleteVariantOverride(...a),
    resolveVariantTranslations: (...a: unknown[]) => svc.resolveVariantTranslations(...a),
  };
});

const listRoute = await import('./route');
const slugRoute = await import('./[slug]/route');
const glossaryRoute = await import('./[slug]/glossary/route');
const overridesRoute = await import('./[slug]/overrides/route');
const resolvedRoute = await import('./[slug]/resolved/route');
const { VariantError } = await import('@/lib/variants');

const pctx = { params: Promise.resolve({ projectId: 'p1' }) };
const sctx = (slug = 'b2b') => ({ params: Promise.resolve({ projectId: 'p1', slug }) });
const req = (method: string, url = 'http://x/api', body?: unknown) =>
  new Request(url, {
    method,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  api.authenticateRequest.mockResolvedValue({ org: { id: 'o1' } });
  api.requireProject.mockResolvedValue({ id: 'p1' });
  api.apiRoleGate.mockReturnValue(null);
  rl.rateLimit.mockResolvedValue({ ok: true });
});

describe('GET/POST /api/v1/projects/[projectId]/variants', () => {
  it('lists variants with read auth and forwards includeArchived', async () => {
    svc.listVariants.mockResolvedValue([{ slug: 'b2b' }]);
    const res = await listRoute.GET(req('GET', 'http://x/api?includeArchived=true'), pctx);
    expect(res.status).toBe(200);
    expect(api.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), 'read');
    expect(svc.listVariants).toHaveBeenCalledWith('p1', { includeArchived: true });
    expect((await res.json()).variants).toEqual([{ slug: 'b2b' }]);
  });

  it('requires project.manage on POST and returns 201 on create', async () => {
    svc.createVariant.mockResolvedValue({ id: 'v1', slug: 'b2b', name: 'B2B' });
    const res = await listRoute.POST(
      req('POST', 'http://x/api', { slug: 'b2b', name: 'B2B', parentSlug: 'base-tier' }),
      pctx,
    );
    expect(res.status).toBe(201);
    expect(api.authenticateRequest).toHaveBeenCalledWith(
      expect.any(Request),
      'write',
      'project.manage',
    );
    expect(svc.createVariant).toHaveBeenCalledWith('p1', {
      slug: 'b2b',
      name: 'B2B',
      parentId: undefined,
      parentSlug: 'base-tier',
      terminologyInstruction: undefined,
    });
  });

  it('returns 400 on invalid JSON or missing fields and maps VariantError', async () => {
    const badJson = await listRoute.POST(req('POST', 'http://x/api', 'not-json'), pctx);
    expect(badJson.status).toBe(400);

    const missingSlug = await listRoute.POST(req('POST', 'http://x/api', { name: 'B2B' }), pctx);
    expect(missingSlug.status).toBe(400);

    svc.createVariant.mockRejectedValueOnce(new VariantError('slug_exists', 'Exists', 409));
    const dup = await listRoute.POST(
      req('POST', 'http://x/api', { slug: 'b2b', name: 'B2B' }),
      pctx,
    );
    expect(dup.status).toBe(409);
  });

  it('enforces auth error, 404 project, and 429 rate limit', async () => {
    api.authenticateRequest.mockResolvedValueOnce({
      error: Response.json({ error: { code: 'unauthorized' } }, { status: 401 }),
    });
    expect((await listRoute.GET(req('GET'), pctx)).status).toBe(401);

    api.requireProject.mockResolvedValueOnce(null);
    expect((await listRoute.GET(req('GET'), pctx)).status).toBe(404);

    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect(
      (await listRoute.POST(req('POST', 'http://x/api', { slug: 'b2b', name: 'B2B' }), pctx))
        .status,
    ).toBe(429);
  });
});

describe('GET/PATCH/DELETE /variants/[slug]', () => {
  it('fetches, updates, archives, and deletes variants', async () => {
    svc.getVariant.mockResolvedValue({ slug: 'b2b' });
    expect((await slugRoute.GET(req('GET'), sctx('b2b'))).status).toBe(200);

    svc.updateVariant.mockResolvedValue({ slug: 'b2b', name: 'Updated' });
    const patched = await slugRoute.PATCH(
      req('PATCH', 'http://x/api', { name: 'Updated', parentId: null }),
      sctx('b2b'),
    );
    expect(patched.status).toBe(200);
    expect(svc.updateVariant).toHaveBeenCalledWith('p1', 'b2b', {
      name: 'Updated',
      parentId: null,
      parentSlug: undefined,
      terminologyInstruction: undefined,
      archivedAt: undefined,
    });

    svc.archiveVariant.mockResolvedValue({ slug: 'b2b', archivedAt: '2026-12-23T00:00:00.000Z' });
    const archived = await slugRoute.DELETE(
      req('DELETE', 'http://x/api?archive=true'),
      sctx('b2b'),
    );
    expect(archived.status).toBe(200);
    expect(svc.archiveVariant).toHaveBeenCalledWith('p1', 'b2b');

    svc.deleteVariant.mockResolvedValue({ deleted: true, id: 'v1', slug: 'b2b' });
    const deleted = await slugRoute.DELETE(req('DELETE', 'http://x/api'), sctx('b2b'));
    expect(deleted.status).toBe(200);
    expect(svc.deleteVariant).toHaveBeenCalledWith('p1', 'b2b');
  });
});

describe('GET/POST/DELETE /variants/[slug]/glossary', () => {
  it('lists, upserts, and deletes glossary terms (query or body termId)', async () => {
    svc.listVariantGlossaryTerms.mockResolvedValue([]);
    expect((await glossaryRoute.GET(req('GET'), sctx())).status).toBe(200);

    svc.upsertVariantGlossaryTerm.mockResolvedValue({
      term: { id: 't1', sourceTerm: 'customer', targetTerm: 'client', kind: 'required' },
      created: true,
    });
    const postRes = await glossaryRoute.POST(
      req('POST', 'http://x/api', {
        sourceTerm: 'customer',
        targetTerm: 'client',
        kind: 'required',
      }),
      sctx(),
    );
    expect(postRes.status).toBe(201);

    svc.deleteVariantGlossaryTerm.mockResolvedValue({ deleted: true, id: 't1' });
    const delQuery = await glossaryRoute.DELETE(req('DELETE', 'http://x/api?termId=t1'), sctx());
    expect(delQuery.status).toBe(200);
    expect(svc.deleteVariantGlossaryTerm).toHaveBeenCalledWith('p1', 'b2b', 't1');

    const delBody = await glossaryRoute.DELETE(
      req('DELETE', 'http://x/api', { termId: 't2' }),
      sctx(),
    );
    expect(delBody.status).toBe(200);
    expect(svc.deleteVariantGlossaryTerm).toHaveBeenCalledWith('p1', 'b2b', 't2');

    const delMissing = await glossaryRoute.DELETE(req('DELETE', 'http://x/api'), sctx());
    expect(delMissing.status).toBe(400);
  });
});

describe('GET/PUT/DELETE /variants/[slug]/overrides', () => {
  it('enforces translate permission and per-language apiRoleGate on PUT/DELETE', async () => {
    svc.listVariantOverrides.mockResolvedValue([]);
    const getRes = await overridesRoute.GET(
      req('GET', 'http://x/api?lng=nl&namespace=common&staleOnly=true&search=foo'),
      sctx(),
    );
    expect(getRes.status).toBe(200);
    expect(svc.listVariantOverrides).toHaveBeenCalledWith('p1', 'b2b', {
      languageCode: 'nl',
      namespace: 'common',
      staleOnly: true,
      search: 'foo',
    });

    api.apiRoleGate.mockReturnValueOnce(
      Response.json({ error: { code: 'forbidden' } }, { status: 403 }),
    );
    const denied = await overridesRoute.PUT(
      req('PUT', 'http://x/api', { keyId: 'k1', languageCode: 'de', value: 'Hallo' }),
      sctx(),
    );
    expect(denied.status).toBe(403);
    expect(svc.upsertVariantOverride).not.toHaveBeenCalled();

    svc.upsertVariantOverride.mockResolvedValue({
      override: { id: 'ov1', value: 'Hallo' },
      revision: { id: 'rev1' },
    });
    const okPut = await overridesRoute.PUT(
      req('PUT', 'http://x/api', { keyId: 'k1', languageCode: 'nl', value: 'Hallo' }),
      sctx(),
    );
    expect(okPut.status).toBe(200);
    expect(api.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), 'write', 'translate');
    expect(api.apiRoleGate).toHaveBeenCalledWith({ id: 'o1' }, 'translate', 'nl');

    svc.deleteVariantOverride.mockResolvedValue({ deleted: true, keyId: 'k1', languageCode: 'nl' });
    const okDel = await overridesRoute.DELETE(
      req('DELETE', 'http://x/api?keyId=k1&lng=nl'),
      sctx(),
    );
    expect(okDel.status).toBe(200);
    expect(svc.deleteVariantOverride).toHaveBeenCalledWith('p1', 'b2b', {
      keyId: 'k1',
      namespace: undefined,
      identifier: undefined,
      languageCode: 'nl',
    });
  });
});

describe('GET /variants/[slug]/resolved', () => {
  it('forwards lng, namespace, and includeDrafts to resolveVariantTranslations', async () => {
    svc.resolveVariantTranslations.mockResolvedValue([
      {
        keyId: 'k1',
        key: 'hello',
        namespace: 'common',
        languageCode: 'en',
        value: 'Hi',
        source: 'variant',
        stale: false,
      },
    ]);
    const res = await resolvedRoute.GET(
      req('GET', 'http://x/api?lng=en&namespace=common&includeDrafts=true'),
      sctx('b2b'),
    );
    expect(res.status).toBe(200);
    expect(svc.resolveVariantTranslations).toHaveBeenCalledWith('p1', 'b2b', {
      languageCode: 'en',
      namespace: 'common',
      includeDrafts: true,
    });
    const data = await res.json();
    expect(data).toMatchObject({ projectId: 'p1', slug: 'b2b', includeDrafts: true, count: 1 });
  });
});
