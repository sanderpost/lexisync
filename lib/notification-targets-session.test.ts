import { beforeEach, describe, expect, it, vi } from 'vitest';

const member = vi.hoisted(() => vi.fn());
vi.mock('@/lib/members-session', () => ({
  requireMemberContext: (...a: unknown[]) => member(...a),
}));

import { requireTargetAdmin } from './notification-targets-session';

beforeEach(() => vi.resetAllMocks());

describe('requireTargetAdmin', () => {
  const req = new Request('http://x');

  it('lets owners and admins in', async () => {
    for (const role of ['owner', 'admin']) {
      member.mockResolvedValue({ role, organizationId: 'o1', actor: { userId: 'u1' } });
      expect(await requireTargetAdmin(req)).toMatchObject({ role, organizationId: 'o1' });
    }
  });

  it('refuses every other role with 403', async () => {
    for (const role of ['manager', 'developer', 'translator', 'reviewer', 'viewer', 'member']) {
      member.mockResolvedValue({ role, organizationId: 'o1' });
      const r: any = await requireTargetAdmin(req);
      expect(r.error.status, role).toBe(403);
    }
  });

  it('passes the unauthorized answer through', async () => {
    const error = new Response(null, { status: 401 });
    member.mockResolvedValue({ error });
    expect(await requireTargetAdmin(req)).toEqual({ error });
  });
});
