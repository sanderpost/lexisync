import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jpegBytes, pngBytes } from '@/lib/editor-v2/test/images';

const db: any = {
  key: { findFirst: vi.fn() },
  screenshot: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
  keyScreenshot: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
};
const auth = vi.fn();
const put = vi.fn();
const read = vi.fn();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/screenshot-storage', () => ({
  putScreenshot: (...a: unknown[]) => put(...a),
  readScreenshot: (...a: unknown[]) => read(...a),
}));

const { GET, POST, PATCH, DELETE } = await import('./route');
const img = await import('./[screenshotId]/route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const json = (method: string, b: unknown) =>
  new Request('http://x', { method, body: typeof b === 'string' ? b : JSON.stringify(b) });
function upload(fields: Record<string, string | Blob>, headers: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return new Request('http://x', { method: 'POST', body: fd, headers });
}
const file = (b: Uint8Array, type = 'image/png') => new Blob([b as BlobPart], { type });

const SHOT = {
  id: 's1',
  width: 1280,
  height: 720,
  contentType: 'image/png',
  bytes: 33,
  createdAt: new Date('2026-12-06T10:00:00Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ access: ALLOW, actor: { userId: 'u1', email: 's@x.nl' } });
  db.key.findFirst.mockResolvedValue({ id: 'k1' });
  put.mockImplementation(async (p: string) => p);
  db.screenshot.create.mockImplementation(async ({ data }: any) => ({
    ...SHOT,
    id: data.id,
    width: data.width,
    height: data.height,
    contentType: data.contentType,
    bytes: data.bytes,
  }));
});

describe('screenshots route (ED-18)', () => {
  it('auth and validation errors', async () => {
    for (const call of [
      () => GET(new Request('http://x/?keyId=k1'), ctx),
      () => POST(upload({}), ctx),
      () => PATCH(json('PATCH', {}), ctx),
      () => DELETE(new Request('http://x/?keyId=k1&screenshotId=s1', { method: 'DELETE' }), ctx),
    ]) {
      auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
      expect((await call()).status).toBe(401);
    }
    expect((await GET(new Request('http://x/'), ctx)).status).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await GET(new Request('http://x/?keyId=nope'), ctx)).status).toBe(404);
    expect((await PATCH(json('PATCH', 'nope'), ctx)).status).toBe(400);
    expect((await PATCH(json('PATCH', { screenshotId: 's1', rect: 'x' }), ctx)).status).toBe(400);
    expect((await PATCH(json('PATCH', { screenshotId: 's1', keyId: 5 }), ctx)).status).toBe(404);
    db.screenshot.findFirst.mockResolvedValueOnce(null);
    expect((await PATCH(json('PATCH', { screenshotId: 'x', keyId: 'k1' }), ctx)).status).toBe(404);
    expect(
      (await DELETE(new Request('http://x/?keyId=k1', { method: 'DELETE' }), ctx)).status,
    ).toBe(400);
    db.keyScreenshot.deleteMany.mockResolvedValueOnce({ count: 0 });
    const del = new Request('http://x/?keyId=k1&screenshotId=s9', { method: 'DELETE' });
    expect((await DELETE(del, ctx)).status).toBe(404);
  });

  it('GET lists the key screenshots with their highlight, or the project list', async () => {
    db.keyScreenshot.findMany.mockResolvedValue([
      { rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, screenshot: SHOT },
      { rect: { broken: true }, screenshot: { ...SHOT, id: 's2' } },
    ]);
    const body = await (await GET(new Request('http://x/?keyId=k1'), ctx)).json();
    expect(db.keyScreenshot.findMany.mock.calls[0][0].where).toEqual({
      keyId: 'k1',
      screenshot: { projectId: 'p1' },
    });
    expect(body.screenshots[0]).toEqual({
      id: 's1',
      width: 1280,
      height: 720,
      contentType: 'image/png',
      bytes: 33,
      createdAt: '2026-12-06T10:00:00.000Z',
      url: '/api/projects/p1/screenshots/s1',
      rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
    });
    expect(body.screenshots[1].rect).toBeNull();
    // Never the storage path.
    expect(JSON.stringify(body)).not.toContain('_private');

    db.screenshot.findMany.mockResolvedValue([{ ...SHOT, _count: { keys: 3 } }]);
    const all = await (await GET(new Request('http://x/?all=1'), ctx)).json();
    expect(db.screenshot.findMany.mock.calls[0][0]).toMatchObject({
      where: { projectId: 'p1' },
      take: 50,
    });
    expect(all.screenshots[0]).toMatchObject({ id: 's1', keyCount: 3 });
  });

  it('POST validates by content and stores privately', async () => {
    expect((await POST(upload({ keyId: 'k1' }), ctx)).status).toBe(400);
    expect((await POST(upload({ keyId: 'k1', file: 'text' }), ctx)).status).toBe(400);
    expect((await POST(new Request('http://x', { method: 'POST', body: 'x' }), ctx)).status).toBe(
      400,
    );
    const big = upload(
      { keyId: 'k1', file: file(pngBytes(1, 1)) },
      { 'content-length': String(6e6) },
    );
    expect((await POST(big, ctx)).status).toBe(413);
    const fake = file(new TextEncoder().encode('<svg/> pretending to be png'), 'image/png');
    expect((await POST(upload({ keyId: 'k1', file: fake }), ctx)).status).toBe(415);
    expect((await POST(upload({ keyId: 'k1', file: file(new Uint8Array()) }), ctx)).status).toBe(
      415,
    );
    const huge = file(pngBytes(1, 1, 5 * 1024 * 1024));
    expect((await POST(upload({ keyId: 'k1', file: huge }), ctx)).status).toBe(413);
    expect(
      (await POST(upload({ keyId: 'k1', file: file(pngBytes(2, 2)), rect: '{' }), ctx)).status,
    ).toBe(400);
    const empty = JSON.stringify({ x: 1, y: 1, w: 1, h: 1 });
    expect(
      (await POST(upload({ keyId: 'k1', file: file(pngBytes(2, 2)), rect: empty }), ctx)).status,
    ).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await POST(upload({ keyId: 'x', file: file(pngBytes(2, 2)) }), ctx)).status).toBe(404);
    expect(put).not.toHaveBeenCalled();
    expect(db.screenshot.create).not.toHaveBeenCalled();

    const res = await POST(
      upload({ keyId: 'k1', file: file(jpegBytes(800, 600), 'image/png') }),
      ctx,
    );
    expect(res.status).toBe(201);
    const [pathname, bytes, type] = put.mock.calls[0];
    expect(pathname).toMatch(/^_private\/screenshots\/p1\/[0-9a-f-]{36}\.jpg$/);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(type).toBe('image/jpeg');
    const data = db.screenshot.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      projectId: 'p1',
      path: pathname,
      width: 800,
      height: 600,
      contentType: 'image/jpeg',
      createdBy: 'u1',
      keys: { create: { keyId: 'k1' } },
    });
    const body = await res.json();
    expect(body.screenshot).toMatchObject({ width: 800, height: 600, rect: null });
    expect(body.screenshot.url).toBe(`/api/projects/p1/screenshots/${data.id}`);

    const rect = JSON.stringify({ x: 0.5, y: 0.5, w: 0.25, h: 0.25 });
    const withRect = await POST(upload({ keyId: 'k1', file: file(pngBytes(4, 4)), rect }), ctx);
    expect((await withRect.json()).screenshot.rect).toEqual({ x: 0.5, y: 0.5, w: 0.25, h: 0.25 });
    expect(db.screenshot.create.mock.calls[1][0].data.keys.create.rect).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.25,
      h: 0.25,
    });

    put.mockRejectedValueOnce(new Error('down'));
    expect((await POST(upload({ keyId: 'k1', file: file(pngBytes(4, 4)) }), ctx)).status).toBe(502);
  });

  it('PATCH links an existing screenshot / sets the highlight; DELETE unlinks', async () => {
    db.screenshot.findFirst.mockResolvedValue(SHOT);
    db.keyScreenshot.upsert.mockResolvedValue({ rect: null });
    let res: Response = await PATCH(json('PATCH', { screenshotId: 's1', keyId: 'k1' }), ctx);
    expect(res.status).toBe(200);
    expect(db.screenshot.findFirst.mock.calls[0][0].where).toEqual({ id: 's1', projectId: 'p1' });
    expect(db.keyScreenshot.upsert.mock.calls[0][0]).toMatchObject({
      where: { keyId_screenshotId: { keyId: 'k1', screenshotId: 's1' } },
      create: { keyId: 'k1', screenshotId: 's1' },
      update: {},
    });
    expect((await res.json()).screenshot.rect).toBeNull();

    db.keyScreenshot.upsert.mockResolvedValue({ rect: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    res = await PATCH(
      json('PATCH', { screenshotId: 's1', keyId: 'k1', rect: { x: 0, y: 0, w: 0.5, h: 0.5 } }),
      ctx,
    );
    expect(db.keyScreenshot.upsert.mock.calls[1][0].update).toEqual({
      rect: { x: 0, y: 0, w: 0.5, h: 0.5 },
    });
    expect((await res.json()).screenshot.rect).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
    await PATCH(json('PATCH', { screenshotId: 's1', keyId: 'k1', rect: null }), ctx);
    const cleared = db.keyScreenshot.upsert.mock.calls[2][0].update.rect;
    expect(cleared).not.toBeNull();
    expect(String(cleared)).toMatch(/JsonNull/);

    db.keyScreenshot.deleteMany.mockResolvedValue({ count: 1 });
    res = await DELETE(
      new Request('http://x/?keyId=k1&screenshotId=s1', { method: 'DELETE' }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(db.keyScreenshot.deleteMany.mock.calls[0][0].where).toEqual({
      keyId: 'k1',
      screenshotId: 's1',
      screenshot: { projectId: 'p1' },
    });
  });

  it('image route: authenticated, project-scoped, safe headers', async () => {
    const ictx = { params: Promise.resolve({ projectId: 'p1', screenshotId: 's1' }) };
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await img.GET(new Request('http://x'), ictx)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    db.screenshot.findFirst.mockResolvedValueOnce(null);
    expect((await img.GET(new Request('http://x'), ictx)).status).toBe(404);
    db.screenshot.findFirst.mockResolvedValue({
      path: '_private/screenshots/p1/s1.png',
      contentType: 'image/png',
    });
    read.mockResolvedValueOnce(null);
    expect((await img.GET(new Request('http://x'), ictx)).status).toBe(404);
    read.mockResolvedValueOnce(pngBytes(3, 3));
    const res = await img.GET(new Request('http://x'), ictx);
    expect(res.status).toBe(200);
    expect(db.screenshot.findFirst.mock.calls.at(-1)[0].where).toEqual({
      id: 's1',
      projectId: 'p1',
    });
    expect(read).toHaveBeenLastCalledWith('_private/screenshots/p1/s1.png');
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toMatch(/^private/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(pngBytes(3, 3));
  });
});
