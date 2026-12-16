import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
const build = vi.fn();
const audit = vi.fn();
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (...args: unknown[]) => auth(...args),
}));
vi.mock('@/lib/project-backup/export', () => ({
  buildProjectBackup: (...args: unknown[]) => build(...args),
}));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (...args: unknown[]) => audit(...args) }));

const { GET } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({
    organizationId: 'org1',
    actor: { userId: 'u1', email: 'a@example.com' },
  });
  build.mockResolvedValue({
    ok: true,
    filename: 'lexisync-backup-shop-2026-12-16.zip',
    bytes: new Uint8Array([80, 75, 5, 6]),
    manifest: { schemaVersion: 1, counts: { keys: 1 } },
  });
});

describe('GET backup (P2-13)', () => {
  it('needs project.manage and passes the refusal on', async () => {
    auth.mockResolvedValue({ error: 'Forbidden', status: 403 });
    const res = await GET(new Request('http://x/backup'), ctx);
    expect(res.status).toBe(403);
    expect(auth).toHaveBeenCalledWith('p1', 'project.manage');
    expect(build).not.toHaveBeenCalled();
  });

  it('returns the zip from the session organization and writes an audit row', async () => {
    const res = await GET(new Request('http://x/backup'), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="lexisync-backup-shop-2026-12-16.zip"',
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(build).toHaveBeenCalledWith('org1', 'p1');
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project.backup.export', actorUserId: 'u1' }),
    );
  });

  it('passes a too-large refusal on', async () => {
    build.mockResolvedValue({ ok: false, status: 413, error: 'too big' });
    const res = await GET(new Request('http://x/backup'), ctx);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too big' });
    expect(audit).not.toHaveBeenCalled();
  });
});
