import { beforeEach, describe, expect, it, vi } from 'vitest';

const api: any = {
  authenticateRequest: vi.fn(),
  requireProject: vi.fn(),
};
const quality: any = { evaluateVariantQualityBySlug: vi.fn() };

vi.mock('@/lib/api', () => ({
  authenticateRequest: (...a: unknown[]) => api.authenticateRequest(...a),
  requireProject: (...a: unknown[]) => api.requireProject(...a),
  corsPreflight: () => new Response(null, { status: 204 }),
  apiOk: (data: unknown, init?: { status?: number }) =>
    Response.json(data, { status: init?.status ?? 200 }),
  apiError: (code: string, message: string, status = 400, extra?: Record<string, unknown>) =>
    Response.json({ error: { code, message, ...extra } }, { status }),
}));
vi.mock('@/lib/variant-quality', () => ({
  evaluateVariantQualityBySlug: (...a: unknown[]) => quality.evaluateVariantQualityBySlug(...a),
}));

const route = await import('./route');
const { VariantError } = await import('@/lib/variants');

const ctx = (slug = 'tickets') => ({ params: Promise.resolve({ projectId: 'p1', slug }) });
const makeReq = (qs = '') =>
  new Request('http://x/api/v1/projects/p1/variants/tickets/quality' + qs);

const report = {
  projectId: 'p1',
  variantId: 'v1',
  slug: 'tickets',
  languageCode: null,
  staleOverrides: [],
  missingOverrides: [],
  draftOverrides: 0,
  summary: { staleCount: 0, missingCount: 0, draftCount: 0 },
};

beforeEach(() => {
  vi.clearAllMocks();
  api.authenticateRequest.mockResolvedValue({ org: { id: 'o1' } });
  api.requireProject.mockResolvedValue({ id: 'p1' });
  quality.evaluateVariantQualityBySlug.mockResolvedValue(report);
});

describe('GET /api/v1/projects/[projectId]/variants/[slug]/quality', () => {
  it('requires authentication and project membership (RBAC read)', async () => {
    api.authenticateRequest.mockResolvedValueOnce({
      error: Response.json({ error: 'unauthorized' }, { status: 401 }),
    });
    expect((await route.GET(makeReq(), ctx())).status).toBe(401);
    expect(api.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), 'read');

    api.requireProject.mockResolvedValueOnce(null);
    expect((await route.GET(makeReq(), ctx())).status).toBe(404);
    expect(quality.evaluateVariantQualityBySlug).not.toHaveBeenCalled();
  });

  it('returns the evaluation report', async () => {
    const res = await route.GET(makeReq(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(report);
    expect(quality.evaluateVariantQualityBySlug).toHaveBeenCalledWith('p1', 'tickets', {
      languageCode: undefined,
    });
  });

  it('passes the languageCode filter (languageCode or lng)', async () => {
    await route.GET(makeReq('?languageCode=nl'), ctx());
    expect(quality.evaluateVariantQualityBySlug).toHaveBeenLastCalledWith('p1', 'tickets', {
      languageCode: 'nl',
    });
    await route.GET(makeReq('?lng=de'), ctx('tickets%2Dx'));
    expect(quality.evaluateVariantQualityBySlug).toHaveBeenLastCalledWith('p1', 'tickets-x', {
      languageCode: 'de',
    });
  });

  it('returns 404 for an unknown variant', async () => {
    quality.evaluateVariantQualityBySlug.mockRejectedValueOnce(
      new VariantError('not_found', 'Variant "missing" not found', 404),
    );
    const res = await route.GET(makeReq(), ctx('missing'));
    expect(res.status).toBe(404);
  });
});
