import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
const preview = vi.fn();
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/import-batch', () => ({
  previewImport: (...args: unknown[]) => preview(...args),
}));

const { POST } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

beforeEach(() => {
  auth.mockReset();
  preview.mockReset();
  auth.mockResolvedValue({ actor: { userId: 'u1', email: 'a@b.c' } });
  preview.mockResolvedValue({
    counts: { new: 1, changed: 0, equal: 0, conflict: 0 },
    rows: [],
  });
});

describe('POST import preview', () => {
  it('requires keys.write and classifies the rows', async () => {
    const res = await POST(
      new Request('http://x', {
        method: 'POST',
        body: JSON.stringify({
          language: 'nl',
          entries: [{ namespace: 'common', key: 'hello', value: 'Hallo' }],
        }),
      }),
      ctx,
    );
    expect(auth).toHaveBeenCalledWith('p1', 'keys.write');
    expect(res.status).toBe(200);
    expect(preview.mock.calls[0][1][0]).toMatchObject({ language: 'nl', namespace: 'common' });
  });

  it('returns the session error', async () => {
    auth.mockResolvedValue({ error: 'Forbidden', status: 403 });
    const res = await POST(new Request('http://x', { method: 'POST', body: '{}' }), ctx);
    expect(res.status).toBe(403);
  });
});
