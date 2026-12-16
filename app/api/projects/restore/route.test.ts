import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const access = vi.fn();
const restore = vi.fn();
vi.mock('@/lib/authz', () => ({ requireSessionAccess: (...a: unknown[]) => access(...a) }));
vi.mock('@/lib/project-backup/restore', () => ({
  restoreProjectBackup: (...a: unknown[]) => restore(...a),
}));

const { POST } = await import('./route');
const { config } = await import('@/proxy');

beforeEach(() => {
  vi.clearAllMocks();
  access.mockResolvedValue({
    session: { email: 'a@example.com' },
    userId: 'u1',
    organizationId: 'org1',
  });
  restore.mockResolvedValue({
    ok: true,
    projectId: 'p-new',
    name: 'Shop',
    counts: {},
    warnings: [],
  });
});

const req = (body: BodyInit, headers: Record<string, string> = {}, query = '') =>
  new Request(`http://x/api/projects/restore${query}`, { method: 'POST', body, headers });

describe('POST /api/projects/restore (P2-13)', () => {
  it('needs project.manage in the session organization', async () => {
    access.mockResolvedValue({ error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) });
    const res = (await POST(req('zip'))) as Response;
    expect(res.status).toBe(403);
    expect(access).toHaveBeenCalledWith('project.manage');
    expect(restore).not.toHaveBeenCalled();
  });

  it('restores into the session organization only, with the optional name', async () => {
    const res = (await POST(req('zip-bytes', {}, '?name=Copy&organizationId=other'))) as Response;
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ projectId: 'p-new' });
    expect(restore.mock.calls[0][0]).toMatchObject({
      organizationId: 'org1',
      name: 'Copy',
      actor: { userId: 'u1', email: 'a@example.com' },
    });
  });

  it('refuses a body over 100 MB before reading it', async () => {
    const res = (await POST(req('x', { 'content-length': String(101 * 1024 * 1024) }))) as Response;
    expect(res.status).toBe(413);
    expect(restore).not.toHaveBeenCalled();
  });

  it('passes a refusal on with its status and code', async () => {
    restore.mockResolvedValue({ ok: false, status: 422, code: 'newer_schema', error: 'newer' });
    const res = (await POST(req('zip'))) as Response;
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'newer', code: 'newer_schema' });
  });

  it('runs through the proxy, so its responses get the proxy security headers', () => {
    const matcher = new RegExp('^' + config.matcher[0] + '$');
    expect(matcher.test('/api/projects/restore')).toBe(true);
    expect(matcher.test('/api/projects/p1/backup')).toBe(true);
    expect(matcher.test('/projects/new')).toBe(true);
  });
});
