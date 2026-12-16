import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn();
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));

const { POST } = await import('./route');

const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const okAuth = {
  session: { userId: 'u1' },
  project: { id: 'p1' },
  organizationId: 'o1',
  actor: { userId: 'u1', email: 'a@b.c' },
};

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue(okAuth);
});

describe('POST /api/projects/:id/import/parse', () => {
  it('requires keys.write and detects a JSON upload', async () => {
    const form = new FormData();
    form.set('file', new File(['{"hello":"Hallo"}'], 'common.json', { type: 'application/json' }));
    form.set('path', 'locales/nl/common.json');
    const res = await POST(
      new Request('http://localhost/api/projects/p1/import/parse', { method: 'POST', body: form }),
      ctx,
    );
    expect(auth).toHaveBeenCalledWith('p1', 'keys.write');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ format: 'json-nested', language: 'nl', namespace: 'common' });
    expect(body.files[0].entries).toEqual([
      { namespace: 'common', key: 'hello', value: 'Hallo', language: 'nl' },
    ]);
    expect(body.limits.maxBytes).toBe(20 * 1024 * 1024);
  });

  it('accepts a raw body with a filename query', async () => {
    const res = await POST(
      new Request('http://localhost/x?filename=en.json', {
        method: 'POST',
        body: '{"hello":"Hello"}',
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect((await res.json()).language).toBe('en');
  });

  it('refuses a path that leaves the upload and a body over 20 MB', async () => {
    const form = new FormData();
    form.set('file', new File(['{}'], 'x.json', { type: 'application/json' }));
    form.set('path', '../secret.json');
    const slipped = await POST(
      new Request('http://localhost/x', { method: 'POST', body: form }),
      ctx,
    );
    expect(slipped.status).toBe(400);

    const huge = new Request('http://localhost/x?filename=a.json', {
      method: 'POST',
      headers: { 'content-length': String(20 * 1024 * 1024 + 1) },
      body: '{}',
    });
    const res = await POST(huge, ctx);
    expect(res.status).toBe(413);
  });

  it('returns the session error without parsing', async () => {
    auth.mockResolvedValue({ error: 'Forbidden', status: 403 });
    const res = await POST(new Request('http://localhost/x', { method: 'POST', body: '{}' }), ctx);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Forbidden' });
  });
});
