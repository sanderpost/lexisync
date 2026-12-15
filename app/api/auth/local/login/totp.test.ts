import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

const local = vi.hoisted(() => ({ loginLocalUser: vi.fn() }));
const session = vi.hoisted(() => ({ startLoginSession: vi.fn(), startTotpChallenge: vi.fn() }));
const audit = vi.hoisted(() => ({ recordLoginEvent: vi.fn() }));
vi.mock('@/lib/local-auth', () => local);
vi.mock('@/lib/session', () => session);
vi.mock('@/lib/audit-log', () => audit);
vi.mock('@/lib/prisma', () => ({ default: {} }));

const { POST } = await import('./route');

const user = {
  id: 'u1',
  email: 'a@b.nl',
  name: 'A',
  image: null,
  isPlatformAdmin: false,
};

function post(returnTo: string) {
  return POST(
    new Request('http://localhost/api/auth/local/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
      body: JSON.stringify({ email: 'a@b.nl', password: 'secret', returnTo }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  local.loginLocalUser.mockResolvedValue({ user, organizationId: 'o1', totpRequired: true });
});

describe('local login with two-factor (P2-08)', () => {
  it('does not open a session until the second factor, and drops an open redirect', async () => {
    const res = await post('//evil.example/phish');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, totpRequired: true });
    expect(session.startTotpChallenge).toHaveBeenCalledWith({
      userId: 'u1',
      email: 'a@b.nl',
      name: 'A',
      image: undefined,
      organizationId: 'o1',
      returnTo: '/dashboard',
      provider: 'local',
    });
    expect(session.startLoginSession).not.toHaveBeenCalled();
    expect(audit.recordLoginEvent).not.toHaveBeenCalled();
  });

  it('keeps a same-origin return path and still signs in when two-factor is off', async () => {
    const res = await post('/projects/1?tab=keys');
    expect(session.startTotpChallenge).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: '/projects/1?tab=keys' }),
    );

    local.loginLocalUser.mockResolvedValue({ user, organizationId: 'o1', totpRequired: false });
    const plain = await post('/settings');
    expect(plain.status).toBe(200);
    expect(await plain.json()).toMatchObject({ ok: true, user });
    expect(session.startLoginSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', organizationId: 'o1' }),
    );
    expect(audit.recordLoginEvent).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, provider: 'local' }),
    );
  });
});
