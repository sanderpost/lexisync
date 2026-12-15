import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  project: { update: vi.fn() },
  projectLanguage: { updateMany: vi.fn(), upsert: vi.fn() },
};
const api: any = {
  authenticateRequest: vi.fn(),
  requireProject: vi.fn(),
};
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/api', () => ({
  authenticateRequest: (...a: unknown[]) => api.authenticateRequest(...a),
  requireProject: (...a: unknown[]) => api.requireProject(...a),
  listProjectLanguages: async () => [],
  corsPreflight: () => new Response(null, { status: 204 }),
  apiOk: (data: unknown) => Response.json(data),
  apiError: (code: string, message: string, status = 400) =>
    Response.json({ error: { code, message } }, { status }),
}));

const { PATCH } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const patch = (b: unknown) =>
  PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(b) }), ctx);

beforeEach(() => {
  vi.clearAllMocks();
  api.authenticateRequest.mockResolvedValue({ org: { id: 'o1' } });
  api.requireProject.mockResolvedValue({ id: 'p1' });
  db.project.update.mockImplementation(async ({ data }: any) => ({
    id: 'p1',
    name: 'Web',
    description: null,
    referenceLng: 'en',
    qualityConfig: null,
    reviewQueueThreshold: data.reviewQueueThreshold ?? null,
    updatedAt: new Date('2026-12-15T10:00:00Z'),
  }));
});

describe('PATCH /api/v1/projects/:id reviewQueueThreshold (P2-07)', () => {
  it('stores a whole number from 1 to 100000, or null for the default', async () => {
    for (const v of [1, 25, 100000, null]) {
      const r = await patch({ reviewQueueThreshold: v });
      expect(r.status).toBe(200);
      expect((await r.json()).reviewQueueThreshold).toBe(v);
      expect(db.project.update.mock.calls.at(-1)![0].data.reviewQueueThreshold).toBe(v);
    }
  });

  it('refuses everything else and changes nothing', async () => {
    for (const v of [0, -1, 1.5, 100001, '10', true, {}]) {
      const r = await patch({ reviewQueueThreshold: v });
      expect(r.status).toBe(400);
      expect((await r.json()).error.code).toBe('invalid_threshold');
    }
    expect(db.project.update).not.toHaveBeenCalled();
  });

  it('leaves the limit alone when the field is not sent', async () => {
    await patch({ name: 'Web' });
    expect(db.project.update.mock.calls[0][0].data).not.toHaveProperty('reviewQueueThreshold');
  });
});
