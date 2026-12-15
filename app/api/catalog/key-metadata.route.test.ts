import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = {
  membership: { findUnique: async () => ({ role: 'owner', languages: [] }) },
  project: { findFirst: vi.fn() },
  namespace: { findUnique: vi.fn(), create: vi.fn(), upsert: vi.fn() },
  key: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  translation: { upsert: vi.fn() },
};

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: 'o1', isLoggedIn: true, userId: 'u1' }),
}));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: async () => null }));
vi.mock('@/lib/api', async () => {
  const { NextResponse } = await import('next/server');
  return {
    authenticateRequest: async () => ({ org: { id: 'o1' } }),
    apiRoleGate: () => null,
    requireProject: async () => ({ id: 'p1', referenceLng: 'en' }),
    apiOk: (data: unknown, init?: { status?: number }) =>
      NextResponse.json(data, { status: init?.status ?? 200 }),
    apiError: (code: string, message: string, status = 400) =>
      NextResponse.json({ error: { code, message } }, { status }),
    corsPreflight: () => new Response(null),
  };
});
vi.mock('@/lib/write-limits', () => ({ checkWriteBudget: async () => null }));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: vi.fn() }));

function req(method: string, body: unknown) {
  return new Request('http://x/api', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findFirst.mockResolvedValue({ id: 'p1', organizationId: 'o1', referenceLng: 'en' });
  db.namespace.findUnique.mockResolvedValue({ id: 'ns1', name: 'common' });
  db.namespace.upsert.mockResolvedValue({ id: 'ns1', name: 'common' });
  db.key.findUnique.mockResolvedValue(null);
  db.key.findMany.mockResolvedValue([]);
  db.key.create.mockImplementation(async ({ data }: any) => ({ id: 'k1', ...data }));
  db.key.update.mockImplementation(async ({ data }: any) => ({
    id: 'k1',
    identifier: 'a',
    ...data,
  }));
});

describe('POST /api/catalog (Add key) metadata', () => {
  it('saves the description, maxLength and tags', async () => {
    const { POST } = await import('./route');
    const res = await POST(
      req('POST', {
        projectId: 'p1',
        identifier: 'welcome.title',
        namespace: 'common',
        description: 'Begroeting op home',
        maxLength: 60,
        tags: ['Nav'],
      }),
    );
    expect(res.status).toBe(201);
    expect(db.key.create).toHaveBeenCalledWith({
      data: {
        identifier: 'welcome.title',
        namespaceId: 'ns1',
        description: 'Begroeting op home',
        maxLength: 60,
        tags: ['nav'],
      },
    });
    expect(await res.json()).toMatchObject({ description: 'Begroeting op home', maxLength: 60 });
  });

  it('rejects a description over 1,000 chars with 400', async () => {
    const { POST } = await import('./route');
    const res = await POST(
      req('POST', { projectId: 'p1', identifier: 'x', description: 'x'.repeat(1001) }),
    );
    expect(res.status).toBe(400);
    expect(db.key.create).not.toHaveBeenCalled();
  });

  it('rejects a negative maxLength with 400', async () => {
    const { POST } = await import('./route');
    const res = await POST(req('POST', { projectId: 'p1', identifier: 'x', maxLength: -5 }));
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/catalog/key', () => {
  it('updates only the given fields', async () => {
    const { PATCH } = await import('./key/route');
    db.key.findFirst.mockResolvedValue({ id: 'k1' });
    const res = await PATCH(req('PATCH', { projectId: 'p1', keyId: 'k1', maxLength: 24 }));
    expect(res.status).toBe(200);
    expect(db.key.update).toHaveBeenCalledWith({ where: { id: 'k1' }, data: { maxLength: 24 } });
    expect(await res.json()).toEqual({
      id: 'k1',
      identifier: 'a',
      description: null,
      maxLength: 24,
      tags: [],
    });
  });

  it('400 on invalid or empty input, 404 for foreign keys', async () => {
    const { PATCH } = await import('./key/route');
    expect((await PATCH(req('PATCH', { keyId: 'k1' }))).status).toBe(400);
    expect(
      (await PATCH(req('PATCH', { projectId: 'p1', keyId: 'k1', description: 'x'.repeat(1001) })))
        .status,
    ).toBe(400);
    expect(
      (await PATCH(req('PATCH', { projectId: 'p1', keyId: 'k1', maxLength: -1 }))).status,
    ).toBe(400);
    expect((await PATCH(req('PATCH', { projectId: 'p1', keyId: 'k1' }))).status).toBe(400);
    db.key.findFirst.mockResolvedValue(null);
    expect((await PATCH(req('PATCH', { projectId: 'p1', keyId: 'k9', tags: [] }))).status).toBe(
      404,
    );
  });
});

describe('POST /api/v1/projects/:id/keys metadata', () => {
  const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

  it('accepts metadata per key and updates existing keys', async () => {
    const { POST } = await import('../v1/projects/[projectId]/keys/route');
    db.key.findMany.mockResolvedValue([{ identifier: 'old' }]);
    db.key.findUnique.mockImplementation(async ({ where }: any) =>
      where.namespaceId_identifier.identifier === 'old' ? { id: 'k0', identifier: 'old' } : null,
    );
    const res = await POST(
      req('POST', {
        namespace: 'common',
        keys: [
          'plain',
          { identifier: 'new', description: 'd' },
          { identifier: 'old', tags: ['t'] },
        ],
      }),
      ctx,
    );
    expect(res.status).toBe(201);
    expect(db.key.create).toHaveBeenCalledWith({
      data: { namespaceId: 'ns1', identifier: 'new', description: 'd' },
    });
    expect(db.key.create).toHaveBeenCalledWith({
      data: { namespaceId: 'ns1', identifier: 'plain' },
    });
    expect(db.key.update).toHaveBeenCalledWith({ where: { id: 'k0' }, data: { tags: ['t'] } });
  });

  it('rejects invalid metadata with 400 before writing', async () => {
    const { POST } = await import('../v1/projects/[projectId]/keys/route');
    const res = await POST(req('POST', { keys: [{ identifier: 'a', maxLength: -1 }] }), ctx);
    expect(res.status).toBe(400);
    expect(db.key.create).not.toHaveBeenCalled();
  });
});

describe('sync keyMeta', () => {
  it('parses and applies keyMeta', async () => {
    const { parseSyncKeyMeta, applySyncKeyMeta } = await import('@/lib/sync');
    expect(parseSyncKeyMeta(undefined)).toEqual({ entries: [] });
    expect(parseSyncKeyMeta([])).toEqual({ error: 'keyMeta must be an object' });
    expect(parseSyncKeyMeta({ common: 'x' })).toEqual({
      error: 'keyMeta.common must be an object',
    });
    expect(parseSyncKeyMeta({ common: { a: { maxLength: -1 } } })).toMatchObject({
      error: expect.stringContaining('keyMeta.common.a'),
    });
    const parsed = parseSyncKeyMeta({ common: { a: { maxLength: 10 }, b: {} } });
    expect(parsed).toEqual({
      entries: [{ namespace: 'common', identifier: 'a', meta: { maxLength: 10 } }],
    });
    db.key.updateMany.mockResolvedValue({ count: 1 });
    expect(await applySyncKeyMeta('p1', (parsed as any).entries)).toBe(1);
    expect(db.key.updateMany).toHaveBeenCalledWith({
      where: { identifier: 'a', namespace: { projectId: 'p1', name: 'common' } },
      data: { maxLength: 10 },
    });
  });
});
