import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
const undo = vi.fn();
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/import-batch', () => ({
  undoImport: (...args: unknown[]) => undo(...args),
}));

const { POST } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1', batchId: 'b1' }) };

beforeEach(() => {
  auth.mockReset();
  undo.mockReset();
  auth.mockResolvedValue({ actor: { userId: 'u1', email: 'a@b.c' } });
});

describe('POST import undo', () => {
  it('undoes that batch for this project', async () => {
    undo.mockResolvedValue({ ok: true, restored: 3 });
    const res = await POST(new Request('http://x', { method: 'POST' }), ctx);
    expect(auth).toHaveBeenCalledWith('p1', 'keys.write');
    expect(undo.mock.calls[0][0]).toMatchObject({ projectId: 'p1', batchId: 'b1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, restored: 3 });
  });

  it('returns 409 when the batch was already undone', async () => {
    undo.mockResolvedValue({ ok: false, status: 409, error: 'This import was already undone' });
    const res = await POST(new Request('http://x', { method: 'POST' }), ctx);
    expect(res.status).toBe(409);
  });
});
