import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VariantError } from '@/lib/variants';

const requireSessionProject = vi.fn();
const listVariants = vi.fn();
const createVariant = vi.fn();
const getVariant = vi.fn();
const updateVariant = vi.fn();
const archiveVariant = vi.fn();
const deleteVariant = vi.fn();
const listVariantGlossaryTerms = vi.fn();
const upsertVariantGlossaryTerm = vi.fn();
const deleteVariantGlossaryTerm = vi.fn();
const listVariantOverrides = vi.fn();
const upsertVariantOverride = vi.fn();
const deleteVariantOverride = vi.fn();
const resolveVariantTranslations = vi.fn();
const evaluateVariantQualityBySlug = vi.fn();
const findVariantCandidateKeysBySlug = vi.fn();
const createVariantGenerateJob = vi.fn();
const rateLimit = vi.fn();

const prismaMock = vi.hoisted(() => ({
  projectLanguage: { findMany: vi.fn() },
  variantOverride: { groupBy: vi.fn() },
}));

vi.mock('@/lib/prisma', () => ({ default: prismaMock }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (...args: any[]) => requireSessionProject(...args),
}));
vi.mock('@/lib/rate-limit', () => ({
  rateLimit: (...args: any[]) => rateLimit(...args),
}));
vi.mock('@/lib/variants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/variants')>();
  return {
    ...actual,
    listVariants: (...args: any[]) => listVariants(...args),
    createVariant: (...args: any[]) => createVariant(...args),
    getVariant: (...args: any[]) => getVariant(...args),
    updateVariant: (...args: any[]) => updateVariant(...args),
    archiveVariant: (...args: any[]) => archiveVariant(...args),
    deleteVariant: (...args: any[]) => deleteVariant(...args),
    listVariantGlossaryTerms: (...args: any[]) => listVariantGlossaryTerms(...args),
    upsertVariantGlossaryTerm: (...args: any[]) => upsertVariantGlossaryTerm(...args),
    deleteVariantGlossaryTerm: (...args: any[]) => deleteVariantGlossaryTerm(...args),
    listVariantOverrides: (...args: any[]) => listVariantOverrides(...args),
    upsertVariantOverride: (...args: any[]) => upsertVariantOverride(...args),
    deleteVariantOverride: (...args: any[]) => deleteVariantOverride(...args),
    resolveVariantTranslations: (...args: any[]) => resolveVariantTranslations(...args),
  };
});
vi.mock('@/lib/variant-quality', () => ({
  evaluateVariantQualityBySlug: (...args: any[]) => evaluateVariantQualityBySlug(...args),
}));
vi.mock('@/lib/variant-ai', () => ({
  findVariantCandidateKeysBySlug: (...args: any[]) => findVariantCandidateKeysBySlug(...args),
  createVariantGenerateJob: (...args: any[]) => createVariantGenerateJob(...args),
}));

import { GET as listRoute, POST as createRoute } from './route';
import {
  GET as getSlugRoute,
  PATCH as patchSlugRoute,
  DELETE as deleteSlugRoute,
} from './[slug]/route';
import {
  GET as getGlossaryRoute,
  POST as postGlossaryRoute,
  DELETE as deleteGlossaryRoute,
} from './[slug]/glossary/route';
import {
  GET as getOverridesRoute,
  PUT as putOverridesRoute,
  DELETE as deleteOverridesRoute,
} from './[slug]/overrides/route';
import { GET as getResolvedRoute } from './[slug]/resolved/route';
import { GET as getQualityRoute } from './[slug]/quality/route';
import { POST as postGenerateRoute } from './[slug]/generate/route';

function makeAuth(opts?: {
  canManage?: boolean;
  canTranslate?: boolean;
  allowedLangs?: string[] | null;
}) {
  const canManage = opts?.canManage ?? true;
  const canTranslate = opts?.canTranslate ?? true;
  const allowedLangs = opts?.allowedLangs ?? null;
  return {
    organizationId: 'org-1',
    actor: { userId: 'u-1', email: 'owner@example.com', userEmail: 'owner@example.com' },
    access: {
      can: (action: string, lang?: string) => {
        if (action === 'project.manage') return canManage;
        if (action === 'translate') {
          if (!canTranslate) return false;
          if (!lang || allowedLangs === null) return true;
          return allowedLangs.includes(lang);
        }
        return true;
      },
      canAll: (action: string) =>
        action === 'translate' ? canTranslate && allowedLangs === null : true,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  rateLimit.mockResolvedValue({ ok: true });
  requireSessionProject.mockResolvedValue(makeAuth());
  prismaMock.projectLanguage.findMany.mockResolvedValue([
    { code: 'en', name: 'English', isSource: true },
    { code: 'nl', name: 'Dutch', isSource: false },
  ]);
  prismaMock.variantOverride.groupBy.mockResolvedValue([]);
});

describe('session dashboard variant routes (VAR-07)', () => {
  it('GET /variants returns 401 when unauthenticated and lists variants with counts when authenticated', async () => {
    requireSessionProject.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    const unauth = await listRoute(new Request('http://localhost/api/projects/p1/variants'), {
      params: Promise.resolve({ projectId: 'p1' }),
    });
    expect(unauth.status).toBe(401);

    listVariants.mockResolvedValueOnce([
      {
        id: 'v1',
        projectId: 'p1',
        slug: 'tickets',
        name: 'Tickets',
        parentId: null,
        parentSlug: null,
        terminologyInstruction: null,
        archivedAt: null,
        overrideCount: 4,
        glossaryTermCount: 2,
        childrenCount: 1,
      },
    ]);
    prismaMock.variantOverride.groupBy
      .mockResolvedValueOnce([{ variantId: 'v1', _count: { _all: 1 } }])
      .mockResolvedValueOnce([{ variantId: 'v1', _count: { _all: 2 } }]);

    const ok = await listRoute(new Request('http://localhost/api/projects/p1/variants'), {
      params: Promise.resolve({ projectId: 'p1' }),
    });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.canManage).toBe(true);
    expect(body.canTranslate).toBe(true);
    expect(body.languages).toHaveLength(2);
    expect(body.variants[0]).toMatchObject({
      slug: 'tickets',
      overrideCount: 4,
      staleCount: 1,
      draftCount: 2,
    });
  });

  it('POST /variants creates a variant and maps VariantError cleanly', async () => {
    createVariant.mockResolvedValueOnce({ id: 'v1', slug: 'tickets', name: 'Tickets' });
    const res = await createRoute(
      new Request('http://localhost/api/projects/p1/variants', {
        method: 'POST',
        body: JSON.stringify({ slug: 'tickets', name: 'Tickets' }),
      }),
      { params: Promise.resolve({ projectId: 'p1' }) },
    );
    expect(res.status).toBe(201);
    expect((await res.json()).variant.slug).toBe('tickets');

    createVariant.mockRejectedValueOnce(new VariantError('variant_exists', 'Already exists', 409));
    const dup = await createRoute(
      new Request('http://localhost/api/projects/p1/variants', {
        method: 'POST',
        body: JSON.stringify({ slug: 'tickets', name: 'Tickets' }),
      }),
      { params: Promise.resolve({ projectId: 'p1' }) },
    );
    expect(dup.status).toBe(409);
  });

  it('GET/PATCH/DELETE /variants/[slug] handle get, update, archive and delete', async () => {
    getVariant.mockResolvedValueOnce({ id: 'v1', slug: 'tickets', name: 'Tickets' });
    const g = await getSlugRoute(new Request('http://localhost/api/projects/p1/variants/tickets'), {
      params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }),
    });
    expect(g.status).toBe(200);

    updateVariant.mockResolvedValueOnce({ id: 'v1', slug: 'tickets', name: 'Tickets Plus' });
    const p = await patchSlugRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Tickets Plus' }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(p.status).toBe(200);
    expect((await p.json()).variant.name).toBe('Tickets Plus');

    archiveVariant.mockResolvedValueOnce({ id: 'v1', slug: 'tickets', archivedAt: new Date() });
    const arch = await deleteSlugRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets?archive=true', {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(arch.status).toBe(200);
    expect((await arch.json()).archived).toBe(true);

    deleteVariant.mockResolvedValueOnce({ deleted: true });
    const del = await deleteSlugRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets', { method: 'DELETE' }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(del.status).toBe(200);
  });

  it('GET/POST/DELETE /variants/[slug]/glossary manage terminology rules', async () => {
    listVariantGlossaryTerms.mockResolvedValueOnce([{ id: 't1', sourceTerm: 'issue' }]);
    const g = await getGlossaryRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/glossary'),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(g.status).toBe(200);

    upsertVariantGlossaryTerm.mockResolvedValueOnce({
      created: true,
      term: { id: 't1', sourceTerm: 'issue', targetTerm: 'ticket', kind: 'required' },
    });
    const p = await postGlossaryRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/glossary', {
        method: 'POST',
        body: JSON.stringify({ sourceTerm: 'issue', targetTerm: 'ticket', kind: 'required' }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(p.status).toBe(201);

    deleteVariantGlossaryTerm.mockResolvedValueOnce({ deleted: true });
    const d = await deleteGlossaryRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/glossary?termId=t1', {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(d.status).toBe(200);
  });

  it('PUT/DELETE /variants/[slug]/overrides enforces per-language translate permission', async () => {
    requireSessionProject.mockResolvedValueOnce(makeAuth({ allowedLangs: ['nl'] }));
    const denied = await putOverridesRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/overrides', {
        method: 'PUT',
        body: JSON.stringify({ keyId: 'k1', languageCode: 'de', value: 'Ticket' }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(denied.status).toBe(403);

    upsertVariantOverride.mockResolvedValueOnce({ override: { id: 'o1' }, revision: { id: 'r1' } });
    const ok = await putOverridesRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/overrides', {
        method: 'PUT',
        body: JSON.stringify({ keyId: 'k1', languageCode: 'nl', value: 'Ticket' }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(ok.status).toBe(200);

    listVariantOverrides.mockResolvedValueOnce([{ id: 'o1' }]);
    const list = await getOverridesRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/overrides'),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(list.status).toBe(200);

    deleteVariantOverride.mockResolvedValueOnce({ deleted: true });
    const del = await deleteOverridesRoute(
      new Request(
        'http://localhost/api/projects/p1/variants/tickets/overrides?keyId=k1&languageCode=nl',
        { method: 'DELETE' },
      ),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(del.status).toBe(200);
  });

  it('GET /resolved, GET /quality, and POST /generate (dryRun + job) work end-to-end', async () => {
    resolveVariantTranslations.mockResolvedValueOnce([
      {
        keyId: 'k1',
        key: 'a',
        namespace: 'common',
        languageCode: 'en',
        value: 'Ticket',
        source: 'variant',
        stale: false,
      },
    ]);
    const resolved = await getResolvedRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/resolved?includeDrafts=true'),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(resolved.status).toBe(200);
    expect((await resolved.json()).count).toBe(1);

    evaluateVariantQualityBySlug.mockResolvedValueOnce({
      projectId: 'p1',
      variantId: 'v1',
      slug: 'tickets',
      languageCode: null,
      staleOverrides: [],
      missingOverrides: [],
      draftOverrides: 0,
      summary: { staleCount: 0, missingCount: 0, draftCount: 0 },
    });
    const qual = await getQualityRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/quality'),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(qual.status).toBe(200);

    findVariantCandidateKeysBySlug.mockResolvedValueOnce({
      variantId: 'v1',
      variantSlug: 'tickets',
      languages: ['nl'],
      totalKeys: 2,
      totalPairs: 2,
      candidates: [],
    });
    const dry = await postGenerateRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/generate', {
        method: 'POST',
        body: JSON.stringify({ dryRun: true }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(dry.status).toBe(200);
    expect((await dry.json()).totalPairs).toBe(2);

    createVariantGenerateJob.mockResolvedValueOnce({
      jobId: 'j1',
      status: 'running',
      itemCount: 2,
      targetLanguages: ['nl'],
      variantId: 'v1',
      variantSlug: 'tickets',
      reused: false,
    });
    const run = await postGenerateRoute(
      new Request('http://localhost/api/projects/p1/variants/tickets/generate', {
        method: 'POST',
        body: JSON.stringify({ dryRun: false }),
      }),
      { params: Promise.resolve({ projectId: 'p1', slug: 'tickets' }) },
    );
    expect(run.status).toBe(200);
    expect((await run.json()).jobId).toBe('j1');
  });
});
