import { beforeEach, describe, expect, it, vi } from 'vitest';

const { session, findMany, findUnique } = vi.hoisted(() => ({
  session: { current: {} as Record<string, unknown> },
  findMany: vi.fn(async () => [{ id: 'p1', name: 'My App' }]),
  findUnique: vi.fn(async () => ({ name: 'VeiligWerk', slug: 'veiligwerk' })),
}));
vi.mock('@/lib/session', () => ({ getSession: async () => session.current }));
vi.mock('@/lib/prisma', () => ({
  default: { project: { findMany }, organization: { findUnique } },
}));

import { GET } from './route';

beforeEach(() => vi.clearAllMocks());

describe('GET /api/projects (ED-24 / NAV-01)', () => {
  it('401 without a session org', async () => {
    session.current = { isLoggedIn: false };
    expect((await GET()).status).toBe(401);
    session.current = { isLoggedIn: true };
    expect((await GET()).status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('lists id + name + orgSlug of the org projects by name', async () => {
    session.current = { isLoggedIn: true, organizationId: 'o1' };
    const res = await GET();
    expect(await res.json()).toEqual({
      orgSlug: 'veiligwerk',
      orgName: 'VeiligWerk',
      projects: [{ id: 'p1', name: 'My App', orgSlug: 'veiligwerk' }],
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'o1' },
      select: { name: true, slug: true },
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: 'o1' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  });
});
