import { beforeEach, describe, expect, it, vi } from 'vitest';

const svc = vi.hoisted(() => ({
  listTargets: vi.fn(),
  createTarget: vi.fn(),
  updateTarget: vi.fn(),
  deleteTarget: vi.fn(),
  testTarget: vi.fn(),
}));
const admin = vi.hoisted(() => vi.fn());
const limit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/notification-targets', async (orig) => ({
  ...(await orig<typeof import('@/lib/notification-targets')>()),
  ...svc,
}));
vi.mock('@/lib/notification-targets-session', () => ({
  requireTargetAdmin: (...a: unknown[]) => admin(...a),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: (...a: unknown[]) => limit(...a) }));

const list = await import('./route');
const one = await import('./[id]/route');
const test = await import('./[id]/test/route');

const ctx = { organizationId: 'o1', actor: { userId: 'u1' } };
const FORBIDDEN = { error: Response.json({ error: 'forbidden' }, { status: 403 }) };
const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request('http://x/api', {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const idCtx = { params: Promise.resolve({ id: 't1' }) };

beforeEach(() => {
  vi.resetAllMocks();
  admin.mockResolvedValue(ctx);
  limit.mockResolvedValue({ ok: true });
});

describe('GET /api/org/notification-targets', () => {
  it('lists the targets with the allowed types and events, uncached', async () => {
    svc.listTargets.mockResolvedValue([{ id: 't1', host: 'hooks.slack.com' }]);
    const r = await list.GET(req('GET'));
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(await r.json()).toMatchObject({
      targets: [{ id: 't1', host: 'hooks.slack.com' }],
      types: ['slack', 'teams'],
      events: ['review_queue', 'job_done', 'publish_failed'],
      defaultEvents: ['review_queue', 'publish_failed'],
      max: 10,
    });
    expect(svc.listTargets).toHaveBeenCalledWith('o1');
  });

  it('is for owners and admins only', async () => {
    admin.mockResolvedValue(FORBIDDEN);
    expect((await list.GET(req('GET'))).status).toBe(403);
    expect(svc.listTargets).not.toHaveBeenCalled();
  });
});

describe('POST /api/org/notification-targets', () => {
  const body = { type: 'slack', name: 'Loc', url: 'https://hooks.slack.com/services/a/b/c' };

  it('creates a target in the language of the request and answers 201 without the URL', async () => {
    svc.createTarget.mockResolvedValue({ ok: true, target: { id: 't1', host: 'hooks.slack.com' } });
    const r = await list.POST(req('POST', body, { 'accept-language': 'nl-NL,nl;q=0.9' }));
    expect(r.status).toBe(201);
    expect(JSON.stringify(await r.json())).not.toContain('services/a');
    expect(svc.createTarget).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'o1',
        type: 'slack',
        name: 'Loc',
        url: body.url,
        lng: 'nl',
      }),
    );
  });

  it('passes service errors on with their status', async () => {
    svc.createTarget.mockResolvedValue({ ok: false, error: 'host_not_allowed', status: 400 });
    const r = await list.POST(req('POST', body));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'host_not_allowed' });
  });

  it('refuses non-admins, bad JSON and too many creates', async () => {
    admin.mockResolvedValue(FORBIDDEN);
    expect((await list.POST(req('POST', body))).status).toBe(403);
    admin.mockResolvedValue(ctx);
    expect((await list.POST(req('POST', 'nope'))).status).toBe(400);
    expect((await list.POST(req('POST', 'null'))).status).toBe(400);
    limit.mockResolvedValue({ ok: false });
    expect((await list.POST(req('POST', body))).status).toBe(429);
    expect(svc.createTarget).not.toHaveBeenCalled();
  });
});

describe('PATCH and DELETE /api/org/notification-targets/:id', () => {
  it('updates with the fields of the body, in the active organization', async () => {
    svc.updateTarget.mockResolvedValue({ ok: true, target: { id: 't1' } });
    const r = await one.PATCH(
      req('PATCH', { enabled: false, url: 'https://hooks.slack.com/services/n/e/w' }),
      idCtx,
    );
    expect(r.status).toBe(200);
    expect(svc.updateTarget).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'o1',
        id: 't1',
        enabled: false,
        url: 'https://hooks.slack.com/services/n/e/w',
      }),
    );
  });

  it('answers errors, bad JSON and non-admins', async () => {
    svc.updateTarget.mockResolvedValue({ ok: false, error: 'not_found', status: 404 });
    expect((await one.PATCH(req('PATCH', {}), idCtx)).status).toBe(404);
    expect((await one.PATCH(req('PATCH', 'x'), idCtx)).status).toBe(400);
    admin.mockResolvedValue(FORBIDDEN);
    expect((await one.PATCH(req('PATCH', {}), idCtx)).status).toBe(403);
    expect((await one.DELETE(req('DELETE'), idCtx)).status).toBe(403);
  });

  it('deletes', async () => {
    svc.deleteTarget.mockResolvedValue({ ok: true });
    const r = await one.DELETE(req('DELETE'), idCtx);
    expect(await r.json()).toEqual({ ok: true });
    expect(svc.deleteTarget).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', id: 't1' }),
    );
    svc.deleteTarget.mockResolvedValue({ ok: false, error: 'not_found', status: 404 });
    expect((await one.DELETE(req('DELETE'), idCtx)).status).toBe(404);
  });
});

describe('POST /api/org/notification-targets/:id/test', () => {
  it('answers ok, or a short code with status 200', async () => {
    svc.testTarget.mockResolvedValue({ ok: true });
    expect(await (await test.POST(req('POST'), idCtx)).json()).toEqual({ ok: true });
    expect(svc.testTarget).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'o1', id: 't1', baseUrl: 'http://x' }),
    );
    svc.testTarget.mockResolvedValue({ ok: false, error: 'timeout', status: 200 });
    const r = await test.POST(req('POST'), idCtx);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: false, error: 'timeout' });
  });

  it('404s an unknown target, refuses non-admins and rate-limits', async () => {
    svc.testTarget.mockResolvedValue({ ok: false, error: 'not_found', status: 404 });
    expect((await test.POST(req('POST'), idCtx)).status).toBe(404);
    admin.mockResolvedValue(FORBIDDEN);
    expect((await test.POST(req('POST'), idCtx)).status).toBe(403);
    admin.mockResolvedValue(ctx);
    limit.mockResolvedValue({ ok: false });
    expect((await test.POST(req('POST'), idCtx)).status).toBe(429);
  });
});
