import { beforeEach, describe, expect, it, vi } from 'vitest';

let ctx: {
  error?: Response;
  organizationId: string;
  role: string;
  actor: Record<string, unknown>;
} = {
  organizationId: 'o1',
  role: 'admin',
  actor: { userId: 'u1', email: 'a@b.nl', role: 'admin', ip: null, userAgent: null },
};
const policy = vi.hoisted(() => ({ setRequireTwoFactor: vi.fn() }));
const db = vi.hoisted(() => ({ organization: { findUnique: vi.fn() } }));
vi.mock('@/lib/members-session', () => ({
  requireMemberContext: async () => ctx,
}));
vi.mock('@/lib/org-security', () => policy);
vi.mock('@/lib/prisma', () => ({ default: db }));

const { GET, PATCH } = await import('./route');

const patch = (body: unknown) =>
  PATCH(
    new Request('http://x/api/org/security', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  ctx = {
    organizationId: 'o1',
    role: 'admin',
    actor: { userId: 'u1', email: 'a@b.nl', role: 'admin', ip: null, userAgent: null },
  };
  db.organization.findUnique.mockResolvedValue({ requireTwoFactor: true });
  policy.setRequireTwoFactor.mockResolvedValue({ ok: true });
});

describe('GET/PATCH /api/org/security', () => {
  it('reports the setting and whether this member may change it', async () => {
    const res = await GET(new Request('http://x/api/org/security'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ requireTwoFactor: true, canManage: true });

    ctx = { ...ctx, role: 'translator' };
    expect((await (await GET(new Request('http://x'))).json()).canManage).toBe(false);

    db.organization.findUnique.mockResolvedValue(null);
    expect((await GET(new Request('http://x'))).status).toBe(404);

    ctx = { error: Response.json({ error: 'unauthorized' }, { status: 401 }) } as typeof ctx;
    expect((await GET(new Request('http://x'))).status).toBe(401);
  });

  it('saves a boolean for an owner or admin and refuses anything else', async () => {
    const res = await patch({ requireTwoFactor: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, requireTwoFactor: false });
    expect(policy.setRequireTwoFactor).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', requireTwoFactor: false }),
    );

    expect((await patch({ requireTwoFactor: 'yes' })).status).toBe(400);
    expect((await patch('nope')).status).toBe(400);

    policy.setRequireTwoFactor.mockResolvedValue({ error: 'forbidden' });
    expect((await patch({ requireTwoFactor: true })).status).toBe(403);

    ctx = { error: Response.json({ error: 'unauthorized' }, { status: 401 }) } as typeof ctx;
    expect((await patch({ requireTwoFactor: true })).status).toBe(401);
  });
});
