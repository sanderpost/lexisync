/** BUG-06: public CDN URLs in publish responses + manifest list, and force flag. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const publishWithAudit = vi.fn();
const rollbackPublish = vi.fn();
const listManifests = vi.fn();
vi.mock('@/lib/publish-audit', () => ({
  publishWithAudit: (...a: unknown[]) => publishWithAudit(...a),
  rollbackPublish: (...a: unknown[]) => rollbackPublish(...a),
  listManifests: (...a: unknown[]) => listManifests(...a),
  listPublishEvents: async () => [],
}));
vi.mock('@/lib/authz', () => ({
  resolveCaller: async () => ({ org: { id: 'o1' }, organizationId: 'o1' }),
}));
vi.mock('@/lib/session', () => ({ getSession: async () => ({ isLoggedIn: false }) }));
vi.mock('@/lib/prisma', () => ({
  default: {
    project: { findFirst: async () => ({ id: 'p1' }) },
    publicationManifest: { findFirst: async () => ({ id: 'm1', projectId: 'p1', entries: [] }) },
    publishedCatalog: { findMany: async () => [] },
  },
}));

const ENV_KEYS = ['NEXT_PUBLIC_CDN_URL', 'CDN_URL', 'NEXT_PUBLIC_APP_URL', 'APP_URL'] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  publishWithAudit.mockReset();
  rollbackPublish.mockReset();
  listManifests.mockReset();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const result = (extra: Record<string, unknown> = {}) => ({
  manifestId: 'm1',
  version: 'production',
  status: 'published',
  languages: ['en'],
  namespaces: ['common'],
  slices: 1,
  entryCount: 1,
  blobOk: true,
  idempotencyKey: 'k',
  sampleUrls: [
    {
      tag: 'http://localhost:3000/cdn/p1/production/en/common.json',
      hash: 'http://localhost:3000/cdn/p1/immutable/abc123/en/common.json',
      language: 'en',
      namespace: 'common',
    },
  ],
  ...extra,
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://127.0.0.1:3000/api/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('POST /api/publish public URLs (BUG-06)', () => {
  it('uses x-forwarded-host/proto behind a reverse proxy and never leaks /api/cdn-files', async () => {
    publishWithAudit.mockResolvedValue(result({ unchanged: true }));
    const { POST } = await import('./route');
    const res = await POST(
      post(
        { projectId: 'p1', version: 'production' },
        { 'x-forwarded-host': 'lexisync.example.com', 'x-forwarded-proto': 'https' },
      ),
    );
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.unchanged).toBe(true);
    expect(body.manifestId).toBe('m1');
    expect(body.cdnBase).toBe('https://lexisync.example.com/cdn');
    expect(body.cdnTagUrl).toBe('https://lexisync.example.com/cdn/p1/production/en/common.json');
    expect(body.cdnImmutableUrl).toBe(
      'https://lexisync.example.com/cdn/p1/immutable/abc123/en/common.json',
    );
    expect(body.sampleUrls[0].hash).toBe(
      'https://lexisync.example.com/cdn/p1/immutable/abc123/en/common.json',
    );
    expect(JSON.stringify(body)).not.toContain('cdn-files');
    expect(publishWithAudit.mock.calls[0][4]).toMatchObject({ force: false });
  });

  it('falls back to the request origin and passes force: true through', async () => {
    publishWithAudit.mockResolvedValue(result());
    const { POST } = await import('./route');
    const res = await POST(post({ projectId: 'p1', version: 'production', force: true }));
    const body = await res.json();
    expect(body.cdnTagUrl).toBe('http://127.0.0.1:3000/cdn/p1/production/en/common.json');
    expect(body.cdnImmutableUrl).toBe(
      'http://127.0.0.1:3000/cdn/p1/immutable/abc123/en/common.json',
    );
    expect(publishWithAudit.mock.calls[0][4]).toMatchObject({ force: true });
  });

  it('prefers NEXT_PUBLIC_APP_URL, then a dedicated CDN host', async () => {
    publishWithAudit.mockResolvedValue(result());
    const { POST } = await import('./route');
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    let body = await (
      await POST(post({ projectId: 'p1', version: 'production' }, { 'x-forwarded-host': 'other' }))
    ).json();
    expect(body.cdnBase).toBe('https://app.example.com/cdn');
    process.env.NEXT_PUBLIC_CDN_URL = 'https://cdn.example.com';
    publishWithAudit.mockResolvedValue(
      result({
        sampleUrls: [
          {
            tag: 'https://cdn.example.com/p1/production/en/common.json',
            hash: 'https://cdn.example.com/p1/immutable/abc123/en/common.json',
            language: 'en',
            namespace: 'common',
          },
        ],
      }),
    );
    body = await (await POST(post({ projectId: 'p1', version: 'production' }))).json();
    expect(body.cdnTagUrl).toBe('https://cdn.example.com/p1/production/en/common.json');
    expect(body.sampleUrls[0].tag).toBe('https://cdn.example.com/p1/production/en/common.json');
  });

  it('rebases rollback sample URLs too', async () => {
    rollbackPublish.mockResolvedValue(result());
    const { POST } = await import('./route');
    const body = await (
      await POST(
        post(
          { action: 'rollback', manifestId: 'm1' },
          { 'x-forwarded-host': 'lexisync.example.com' },
        ),
      )
    ).json();
    expect(body.sampleUrls[0].tag).toBe(
      'https://lexisync.example.com/cdn/p1/production/en/common.json',
    );
  });
});

describe('GET /api/publish manifests public URLs (BUG-06)', () => {
  const manifests = [
    {
      id: 'm1',
      status: 'published',
      cdnUrls: [
        {
          language: 'en',
          namespace: 'common',
          tag: 'http://localhost:3000/cdn/p1/production/en/common.json',
          immutable: 'http://localhost:3000/cdn/p1/immutable/abc/en/common.json',
        },
      ],
    },
    { id: 'm0', status: 'failed' },
  ];

  it('rebases manifest URLs for ?manifests=1 and the overview listing', async () => {
    listManifests.mockResolvedValue(manifests);
    const { GET } = await import('./route');
    const headers = { 'x-forwarded-host': 'lexisync.example.com', 'x-forwarded-proto': 'https' };
    let body = await (
      await GET(
        new Request('http://127.0.0.1:3000/api/publish?projectId=p1&manifests=1', { headers }),
      )
    ).json();
    expect(body.manifests[0].cdnUrls[0].immutable).toBe(
      'https://lexisync.example.com/cdn/p1/immutable/abc/en/common.json',
    );
    expect(body.manifests[1].cdnUrls).toBeUndefined();
    body = await (
      await GET(new Request('http://127.0.0.1:3000/api/publish?projectId=p1', { headers }))
    ).json();
    expect(body.manifests[0].cdnUrls[0].tag).toBe(
      'https://lexisync.example.com/cdn/p1/production/en/common.json',
    );
  });
});
