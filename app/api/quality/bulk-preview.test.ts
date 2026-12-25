/** UX-03: GET /api/quality?op=bulk_preview (read-only bulk preview). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  translation: { count: vi.fn(), findMany: vi.fn() },
};
const auth = vi.fn();
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));

const { GET } = await import('./route');

const row = (identifier: string, languageCode: string, origin = 'ai') => ({
  languageCode,
  origin,
  reviewStatus: 'unreviewed',
  value: `v-${identifier}`,
  key: { identifier, namespace: { name: 'common' } },
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ project: { id: 'p1', organizationId: 'o1' } });
  db.translation.count.mockResolvedValue(14);
  db.translation.findMany.mockResolvedValue([row('a', 'nl'), row('b', 'nl')]);
});

describe('GET /api/quality op=bulk_preview (UX-03)', () => {
  it('returns the match count and sample rows for the language + origin filter', async () => {
    const res = await GET(
      new Request('http://x/api/quality?projectId=p1&op=bulk_preview&language=NL&origin=ai'),
    );
    expect(res.status).toBe(200);
    expect(auth).toHaveBeenCalledWith('p1', 'read');
    const where = {
      key: { namespace: { projectId: 'p1' } },
      languageCode: 'nl',
      origin: 'ai',
    };
    expect(db.translation.count).toHaveBeenCalledWith({ where });
    expect(db.translation.findMany.mock.calls[0][0]).toMatchObject({ where, take: 10 });
    expect(await res.json()).toEqual({
      matched: 14,
      sample: [
        {
          namespace: 'common',
          identifier: 'a',
          languageCode: 'nl',
          origin: 'ai',
          reviewStatus: 'unreviewed',
          value: 'v-a',
        },
        {
          namespace: 'common',
          identifier: 'b',
          languageCode: 'nl',
          origin: 'ai',
          reviewStatus: 'unreviewed',
          value: 'v-b',
        },
      ],
    });
  });

  it('without filters matches every translation of the project only', async () => {
    await GET(new Request('http://x/api/quality?projectId=p1&op=bulk_preview&languageCode=de'));
    expect(db.translation.count).toHaveBeenCalledWith({
      where: { key: { namespace: { projectId: 'p1' } }, languageCode: 'de' },
    });
    await GET(new Request('http://x/api/quality?projectId=p1&op=bulk_preview'));
    expect(db.translation.count).toHaveBeenLastCalledWith({
      where: { key: { namespace: { projectId: 'p1' } } },
    });
  });

  it('refuses callers without project access and never queries', async () => {
    auth.mockResolvedValue({ error: 'Forbidden', status: 403 });
    const res = await GET(new Request('http://x/api/quality?projectId=p2&op=bulk_preview'));
    expect(res.status).toBe(403);
    expect(db.translation.count).not.toHaveBeenCalled();
  });

  it('requires projectId', async () => {
    const res = await GET(new Request('http://x/api/quality?op=bulk_preview'));
    expect(res.status).toBe(400);
  });
});
