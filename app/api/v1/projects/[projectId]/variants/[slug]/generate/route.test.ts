import { beforeEach, describe, expect, it, vi } from 'vitest';

const api: any = {
  authenticateRequest: vi.fn(),
  requireProject: vi.fn(),
};
const rl: any = { rateLimit: vi.fn() };
const variantAi: any = {
  findVariantCandidateKeysBySlug: vi.fn(),
  createVariantGenerateJob: vi.fn(),
};

vi.mock('@/lib/api', () => ({
  authenticateRequest: (...a: unknown[]) => api.authenticateRequest(...a),
  requireProject: (...a: unknown[]) => api.requireProject(...a),
  corsPreflight: () => new Response(null, { status: 204 }),
  apiOk: (data: unknown, init?: { status?: number }) =>
    Response.json(data, { status: init?.status ?? 200 }),
  apiForbidden: (message: string) =>
    Response.json({ error: { code: 'forbidden', message } }, { status: 403 }),
  apiError: (code: string, message: string, status = 400, extra?: Record<string, unknown>) =>
    Response.json({ error: { code, message, ...extra } }, { status }),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: (...a: unknown[]) => rl.rateLimit(...a) }));
vi.mock('@/lib/variant-ai', () => ({
  findVariantCandidateKeysBySlug: (...a: unknown[]) =>
    variantAi.findVariantCandidateKeysBySlug(...a),
  createVariantGenerateJob: (...a: unknown[]) => variantAi.createVariantGenerateJob(...a),
}));

const route = await import('./route');
const { VariantError } = await import('@/lib/variants');

const ctx = (slug = 'tickets') => ({ params: Promise.resolve({ projectId: 'p1', slug }) });
const makeReq = (body?: unknown) =>
  new Request('http://x/api/v1/projects/p1/variants/tickets/generate', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  api.authenticateRequest.mockResolvedValue({
    org: { id: 'o1', access: { canAll: () => true } },
  });
  api.requireProject.mockResolvedValue({ id: 'p1' });
  rl.rateLimit.mockResolvedValue({ ok: true });
});

describe('POST /api/v1/projects/[projectId]/variants/[slug]/generate', () => {
  it('enforces auth, RBAC (canAll translate), rate limit, and project membership', async () => {
    api.authenticateRequest.mockResolvedValueOnce({
      error: Response.json({ error: 'unauthorized' }, { status: 401 }),
    });
    expect((await route.POST(makeReq({}), ctx())).status).toBe(401);

    api.authenticateRequest.mockResolvedValueOnce({
      org: { id: 'o1', access: { canAll: () => false } },
    });
    expect((await route.POST(makeReq({}), ctx())).status).toBe(403);

    rl.rateLimit.mockResolvedValueOnce({ ok: false });
    expect((await route.POST(makeReq({}), ctx())).status).toBe(429);

    api.requireProject.mockResolvedValueOnce(null);
    expect((await route.POST(makeReq({}), ctx())).status).toBe(404);
  });

  it('supports dryRun: true without creating a TranslateJob', async () => {
    variantAi.findVariantCandidateKeysBySlug.mockResolvedValue({
      variantId: 'v1',
      variantSlug: 'tickets',
      languages: ['en', 'nl'],
      totalKeys: 1,
      totalPairs: 2,
      candidates: [
        {
          keyId: 'k1',
          key: 'tasks.title',
          namespace: 'common',
          languageCode: 'nl',
          baseValue: 'Open taken',
          baseRevisionId: 'rev-1',
          sourceValue: 'Open tasks',
          sourceRevisionId: 'rev-0',
          matchedTerms: ['Task'],
        },
      ],
    });

    const res = await route.POST(
      makeReq({ dryRun: true, languages: ['en', 'nl'], skipExisting: true }),
      ctx('tickets'),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      dryRun: true,
      projectId: 'p1',
      variantId: 'v1',
      variantSlug: 'tickets',
      totalKeys: 1,
      totalPairs: 2,
    });
    expect(variantAi.createVariantGenerateJob).not.toHaveBeenCalled();
  });

  it('rejects archived variants with 409 and unknown variants with 404', async () => {
    variantAi.findVariantCandidateKeysBySlug.mockRejectedValueOnce(
      new VariantError('variant_archived', 'Variant "tickets" is archived', 409),
    );
    const res409 = await route.POST(makeReq({ dryRun: true }), ctx('tickets'));
    expect(res409.status).toBe(409);

    variantAi.createVariantGenerateJob.mockRejectedValueOnce(
      new VariantError('not_found', 'Variant "missing" not found', 404),
    );
    const res404 = await route.POST(makeReq({}), ctx('missing'));
    expect(res404.status).toBe(404);
  });

  it('creates a variant_generate TranslateJob and returns summary', async () => {
    variantAi.createVariantGenerateJob.mockResolvedValue({
      jobId: 'job-99',
      status: 'queued',
      itemCount: 4,
      targetLanguages: ['en', 'nl'],
      variantId: 'v1',
      variantSlug: 'tickets',
      reused: false,
    });

    const res = await route.POST(
      makeReq({ languages: ['en', 'nl'], keyIds: ['k1', 'k2'], skipExisting: false }),
      ctx('tickets'),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      jobId: 'job-99',
      status: 'queued',
      itemCount: 4,
      variantId: 'v1',
      variantSlug: 'tickets',
      reused: false,
    });
    expect(variantAi.createVariantGenerateJob).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'o1',
        projectId: 'p1',
        slug: 'tickets',
        languages: ['en', 'nl'],
        keyIds: ['k1', 'k2'],
        skipExisting: false,
      }),
    );
  });

  it('returns 403 when platform AI is disabled and 400 on invalid payload', async () => {
    variantAi.createVariantGenerateJob.mockRejectedValueOnce(
      new Error('ai_disabled_by_platform_admin'),
    );
    expect((await route.POST(makeReq({}), ctx())).status).toBe(403);

    expect((await route.POST(makeReq({ languages: 'nl' }), ctx())).status).toBe(400);
    expect((await route.POST(makeReq({ dryRun: 'yes' }), ctx())).status).toBe(400);
  });
});
