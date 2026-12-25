import { beforeEach, describe, expect, it, vi } from 'vitest';

const findMany = vi.fn();
const groupBy = vi.fn();
const membershipFindUnique = vi.fn();
let session: Record<string, unknown> = {};
vi.mock('@/lib/prisma', () => ({
  default: {
    translateJob: {
      findMany: (...a: unknown[]) => findMany(...a),
      groupBy: (...a: unknown[]) => groupBy(...a),
    },
    membership: {
      findUnique: (...a: unknown[]) => membershipFindUnique(...a),
    },
  },
}));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));

describe('GET /api/intelligence?action=list_jobs&scope=org (BUG-01)', () => {
  beforeEach(() => {
    findMany.mockReset();
    groupBy.mockReset();
    membershipFindUnique.mockReset();
    membershipFindUnique.mockResolvedValue({ role: 'developer', languages: [] });
    session = { isLoggedIn: true, userId: 'u1', organizationId: 'o1' };
  });

  it('lists org jobs without a projectId (no 400)', async () => {
    findMany.mockResolvedValue([
      {
        id: 'j1',
        projectId: 'p1',
        status: 'running',
        createdAt: new Date('2026-12-21T00:00:00Z'),
        project: { id: 'p1', name: 'Web' },
      },
    ]);
    groupBy.mockResolvedValue([{ status: 'running', _count: { _all: 1 } }]);
    const { GET } = await import('@/app/api/intelligence/route');
    const res = await GET(
      new Request('http://x/api/intelligence?action=list_jobs&scope=org&limit=50'),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.jobs).toHaveLength(1);
    expect(body.jobs[0]).toMatchObject({ id: 'j1', projectId: 'p1', projectName: 'Web' });
    expect(body.total).toBe(1);
    expect(body.canCancelJobs).toBe(true);
  });

  it('reports canCancelJobs=false for language-scoped translators and viewers (BUG-05)', async () => {
    findMany.mockResolvedValue([]);
    groupBy.mockResolvedValue([]);
    const { GET } = await import('@/app/api/intelligence/route');
    for (const role of ['translator', 'viewer']) {
      membershipFindUnique.mockResolvedValue({ role, languages: ['nl'] });
      const res = await GET(
        new Request('http://x/api/intelligence?action=list_jobs&scope=org&limit=50'),
      );
      expect(res.status).toBe(200);
      expect((await res.json()).canCancelJobs).toBe(false);
    }
    membershipFindUnique.mockResolvedValue(null);
    const res = await GET(
      new Request('http://x/api/intelligence?action=list_jobs&scope=org&limit=50'),
    );
    expect((await res.json()).canCancelJobs).toBe(false);
    expect(findMany.mock.calls[0][0]).toMatchObject({ where: { organizationId: 'o1' }, take: 51 });
  });

  it('returns 401 (not 400) when signed out', async () => {
    session = { isLoggedIn: false };
    const { GET } = await import('@/app/api/intelligence/route');
    const res = await GET(
      new Request('http://x/api/intelligence?action=list_jobs&scope=org&limit=50'),
    );
    expect(res.status).toBe(401);
  });

  it('still requires projectId for project-scoped actions', async () => {
    const { GET } = await import('@/app/api/intelligence/route');
    const res = await GET(new Request('http://x/api/intelligence?action=list_jobs'));
    expect(res.status).toBe(400);
  });
});
