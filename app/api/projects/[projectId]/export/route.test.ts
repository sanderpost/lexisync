import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readZip } from '@/lib/formats/zip-safe';

const build = vi.fn();
vi.mock('@/lib/prisma', () => ({
  default: { project: { findUnique: vi.fn(async () => ({ referenceLng: 'en' })) } },
}));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: vi.fn(async () => ({ actor: { userId: 'u1' } })),
}));
vi.mock('@/lib/export-catalog', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/export-catalog')>('@/lib/export-catalog');
  return { ...actual, buildExportCatalog: (...args: unknown[]) => build(...args) };
});

const { GET } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

beforeEach(() => {
  build.mockReset();
  build.mockResolvedValue({ en: { common: { hello: 'Hello' } } });
});

describe('GET export', () => {
  it('returns a zip and asks for approved revisions when that box is on', async () => {
    const res = await GET(
      new Request('http://x/export?format=json-nested&zip=1&onlyApproved=1&language=nl'),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    const files = readZip(new Uint8Array(await res.arrayBuffer()));
    expect(new TextDecoder().decode(files[0].bytes)).toContain('Hello');
    expect(build.mock.calls[0][0]).toMatchObject({
      onlyApproved: true,
      languages: ['nl'],
      referenceLng: 'en',
    });
  });
});
