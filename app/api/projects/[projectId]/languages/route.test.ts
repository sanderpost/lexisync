import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  project: { findFirst: vi.fn() },
  projectLanguage: { findUnique: vi.fn(), update: vi.fn(async () => ({})) },
}));
const gate = vi.hoisted(() => ({
  current: { organizationId: 'o1' } as { organizationId: string } | { error: Response },
}));

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/authz', () => ({
  requireSessionAccess: async () => gate.current,
}));

const { PATCH } = await import('./route');

const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const req = (body: unknown) =>
  new Request('http://x/api/projects/p1/languages', {
    method: 'PATCH',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  gate.current = { organizationId: 'o1' };
  db.project.findFirst.mockResolvedValue({ id: 'p1' });
});

describe('PATCH /api/projects/:id/languages review required (P2-05)', () => {
  it('returns the auth error unchanged', async () => {
    gate.current = {
      error: new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    };
    const res = await PATCH(req({ code: 'nl', reviewRequired: true }) as never, ctx);
    expect(res.status).toBe(401);
    expect(db.projectLanguage.update).not.toHaveBeenCalled();
  });

  it('403 when the project is not in this organization', async () => {
    db.project.findFirst.mockResolvedValue(null);
    const res = await PATCH(req({ code: 'nl', reviewRequired: true }) as never, ctx);
    expect(res.status).toBe(403);
  });

  it('400 without a code or a boolean', async () => {
    expect((await PATCH(req({ reviewRequired: true }) as never, ctx)).status).toBe(400);
    expect((await PATCH(req({ code: 'nl', reviewRequired: 'yes' }) as never, ctx)).status).toBe(
      400,
    );
    expect((await PATCH(req('not-json') as never, ctx)).status).toBe(400);
  });

  it('404 when the language is not on the project', async () => {
    db.projectLanguage.findUnique.mockResolvedValue(null);
    const res = await PATCH(req({ code: 'nl', reviewRequired: true }) as never, ctx);
    expect(res.status).toBe(404);
  });

  it('refuses the source language', async () => {
    db.projectLanguage.findUnique.mockResolvedValue({ id: 'l1', isSource: true });
    const res = await PATCH(req({ code: 'en', reviewRequired: true }) as never, ctx);
    expect(res.status).toBe(400);
    expect(db.projectLanguage.update).not.toHaveBeenCalled();
  });

  it('stores the flag for a target language', async () => {
    db.projectLanguage.findUnique.mockResolvedValue({ id: 'l1', isSource: false });
    const res = await PATCH(req({ code: ' NL ', reviewRequired: true }) as never, ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, reviewRequired: true });
    expect(db.projectLanguage.findUnique).toHaveBeenCalledWith({
      where: { projectId_code: { projectId: 'p1', code: 'nl' } },
    });
    expect(db.projectLanguage.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { reviewRequired: true },
    });
  });
});
