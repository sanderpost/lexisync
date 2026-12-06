import { beforeEach, describe, expect, it, vi } from 'vitest';

const { session, findMany } = vi.hoisted(() => ({
  session: { current: {} as Record<string, unknown> },
  findMany: vi.fn(async () => [{ id: 'p1', name: 'My App' }]),
}));
vi.mock('@/lib/session', () => ({ getSession: async () => session.current }));
vi.mock('@/lib/prisma', () => ({ default: { project: { findMany } } }));

import { GET } from './route';

beforeEach(() => vi.clearAllMocks());

describe('GET /api/projects (ED-24)', () => {
  it('401 without a session org', async () => {
    session.current = { isLoggedIn: false };
    expect((await GET()).status).toBe(401);
    session.current = { isLoggedIn: true };
    expect((await GET()).status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('lists id + name of the org projects by name', async () => {
    session.current = { isLoggedIn: true, organizationId: 'o1' };
    const res = await GET();
    expect(await res.json()).toEqual({ projects: [{ id: 'p1', name: 'My App' }] });
    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: 'o1' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  });
});
