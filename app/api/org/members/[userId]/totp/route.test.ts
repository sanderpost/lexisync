import { beforeEach, describe, expect, it, vi } from 'vitest';

let ctx: { error?: Response; organizationId: string; actor: Record<string, unknown> } = {
  organizationId: 'o1',
  actor: { userId: 'admin', email: 'a@b.nl', role: 'owner', ip: null, userAgent: null },
};
const reset = vi.hoisted(() => ({ resetMemberTotp: vi.fn() }));
vi.mock('@/lib/members-session', () => ({ requireMemberContext: async () => ctx }));
vi.mock('@/lib/totp-reset', () => reset);

const { POST } = await import('./route');

function post(userId = 'member') {
  return POST(new Request('http://x/api/org/members/' + userId + '/totp', { method: 'POST' }), {
    params: Promise.resolve({ userId }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ctx = {
    organizationId: 'o1',
    actor: { userId: 'admin', email: 'a@b.nl', role: 'owner', ip: null, userAgent: null },
  };
  reset.resetMemberTotp.mockResolvedValue({ ok: true });
});

describe('POST /api/org/members/:userId/totp', () => {
  it('resets another member and maps each refusal', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(reset.resetMemberTotp).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', userId: 'member' }),
    );

    for (const [error, status] of [
      ['forbidden', 403],
      ['self', 400],
      ['not_found', 404],
      ['not_enabled', 409],
    ] as const) {
      reset.resetMemberTotp.mockResolvedValueOnce({ error });
      const refused = await post();
      expect(refused.status).toBe(status);
      expect(await refused.json()).toEqual({ error });
    }

    ctx = { error: Response.json({ error: 'unauthorized' }, { status: 401 }) } as typeof ctx;
    expect((await post()).status).toBe(401);
  });
});
