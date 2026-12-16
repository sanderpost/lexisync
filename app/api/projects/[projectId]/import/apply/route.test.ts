import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
const apply = vi.fn();
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/import-batch', () => ({
  applyImport: (...args: unknown[]) => apply(...args),
}));

const { POST } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

beforeEach(() => {
  auth.mockReset();
  apply.mockReset();
  auth.mockResolvedValue({ actor: { userId: 'u1', email: 'a@b.c' } });
  apply.mockResolvedValue({ batchId: 'b1', counts: {}, written: 1, skipped: 0 });
});

function post(body: unknown) {
  return POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), ctx);
}

describe('POST import apply', () => {
  it('writes one batch with the chosen strategy and status', async () => {
    const res = await post({
      strategy: 'fill_empty',
      contentStatus: 'draft',
      entries: [{ namespace: 'common', key: 'hello', language: 'nl', value: 'Hallo' }],
    });
    expect(res.status).toBe(200);
    expect(apply.mock.calls[0][0]).toMatchObject({
      projectId: 'p1',
      strategy: 'fill_empty',
      contentStatus: 'draft',
      actor: { userId: 'u1', email: 'a@b.c' },
    });
    expect(await res.json()).toMatchObject({ batchId: 'b1' });
  });

  it('refuses an unknown strategy', async () => {
    const res = await post({ strategy: 'merge', contentStatus: 'active', entries: [] });
    expect(res.status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });
});
