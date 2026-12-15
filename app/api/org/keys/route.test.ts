import { beforeEach, describe, expect, it, vi } from 'vitest';

let role = 'owner';
/** When set, every scope check reports these scopes as beyond the creator's role. */
let beyond: string[] | null = null;

const db: any = {
  organization: { findUnique: vi.fn(), update: vi.fn() },
  apiCredential: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  user: { findMany: vi.fn() },
  membership: { findUnique: vi.fn(async () => ({ role, languages: [] })) },
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
};
const audit = vi.fn(async (_entry?: unknown) => ({}));

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: (entry: unknown) => audit(entry) }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({
    isLoggedIn: true,
    userId: 'u1',
    email: 'owner@x.nl',
    organizationId: 'o1',
  }),
}));
vi.mock('@/lib/authz', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/authz')>();
  return {
    ...actual,
    scopesBeyondRole: (
      access: Parameters<typeof actual.scopesBeyondRole>[0],
      scopes: readonly string[],
    ) => beyond ?? actual.scopesBeyondRole(access, scopes),
  };
});

const { GET, POST, DELETE } = await import('./route');

const ORG = {
  id: 'o1',
  apiKeyPreview: 'sk_abcd…wxyz',
  publicApiKeyPreview: 'pub_ab…wxyz',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function cred(over: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    name: 'CI',
    scopes: ['read'],
    revokedAt: null,
    lastUsedAt: null,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    expiresAt: null,
    keyPreview: 'sk_prev…iew1',
    projectId: null,
    project: null,
    createdById: null,
    // Present on the row so a mapper that spreads the record would leak the hash.
    key: 'sha256$deadbeef',
    ...over,
  };
}

function post(body: unknown) {
  return POST(
    new Request('http://x/api/org/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  role = 'owner';
  beyond = null;
  db.membership.findUnique.mockImplementation(async () => ({ role, languages: [] }));
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.organization.findUnique.mockResolvedValue(ORG);
  db.organization.update.mockResolvedValue({ id: 'o1' });
  db.apiCredential.findMany.mockResolvedValue([]);
  db.apiCredential.findFirst.mockResolvedValue(null);
  db.apiCredential.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'c-new',
      createdAt: new Date('2026-12-15T00:00:00.000Z'),
      revokedAt: null,
      lastUsedAt: null,
      expiresAt: data.expiresAt ?? null,
      ...data,
    }),
  );
  db.apiCredential.update.mockResolvedValue({});
  db.user.findMany.mockResolvedValue([]);
});

describe('GET /api/org/keys', () => {
  it('lists previews, creators and a rotate hint for keys with no creator, never the hash', async () => {
    db.apiCredential.findMany.mockResolvedValue([
      cred({ id: 'old', name: 'Legacy cred', createdById: null }),
      cred({
        id: 'new',
        name: 'Mine',
        createdById: 'u9',
        scopes: ['read', 'publish'],
        projectId: 'p1',
        project: { name: 'Demo' },
        lastUsedAt: new Date('2026-12-01T00:00:00.000Z'),
      }),
      cred({ id: 'gone', name: 'Orphan', createdById: 'u-gone' }),
    ]);
    db.user.findMany.mockResolvedValue([{ id: 'u9', name: 'Ada', email: 'ada@x.nl' }]);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.apiKey).toBe('sk_abcd…wxyz');
    expect(body.canRotateLegacy).toBe(true);
    expect(body.legacy.secret).toEqual({ preview: 'sk_abcd…wxyz', rotateRecommended: true });
    expect(body.legacy.public.rotateRecommended).toBe(true);
    expect(
      body.credentials.map((c: { id: string; rotateRecommended: boolean; creator: unknown }) => ({
        id: c.id,
        rotateRecommended: c.rotateRecommended,
        creator: c.creator,
      })),
    ).toEqual([
      { id: 'old', rotateRecommended: true, creator: null },
      {
        id: 'new',
        rotateRecommended: false,
        creator: { id: 'u9', name: 'Ada', email: 'ada@x.nl' },
      },
      { id: 'gone', rotateRecommended: false, creator: null },
    ]);
    expect(body.credentials[1].projectName).toBe('Demo');
    expect(body.credentials[0].key).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('sha256$');
    expect(db.apiCredential.findMany.mock.calls[0][0].select.key).toBeUndefined();
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['u9', 'u-gone'] } },
      select: { id: true, name: true, email: true },
    });
  });

  it('tells a developer they cannot rotate the organization keys', async () => {
    role = 'developer';
    const body = await (await GET()).json();
    expect(body.canRotateLegacy).toBe(false);
  });

  it('refuses a viewer', async () => {
    role = 'viewer';
    expect((await GET()).status).toBe(403);
    expect(db.apiCredential.findMany).not.toHaveBeenCalled();
  });
});

describe('POST /api/org/keys', () => {
  it('creates a scoped key, stores only the hash, and audits without the secret', async () => {
    const res = await post({ name: 'CI', scopes: ['read', 'nope'] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.key).toMatch(/^sk_[0-9a-f]{32}$/);
    expect(body.name).toBe('CI');
    expect(body.scopes).toEqual(['read']);
    const stored = db.apiCredential.create.mock.calls[0][0].data;
    expect(stored.key).toMatch(/^sha256\$[0-9a-f]{64}$/);
    expect(stored.key).not.toContain(body.key);
    expect(stored.createdById).toBe('u1');
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.keys.create',
        actorUserId: 'u1',
        actorEmail: 'owner@x.nl',
        meta: expect.objectContaining({ organizationId: 'o1', credentialId: 'c-new', name: 'CI' }),
      }),
    );
    expect(JSON.stringify(audit.mock.calls)).not.toContain(body.key);
  });

  it('rejects an empty scope list and scopes the creator role cannot hand out', async () => {
    expect((await post({ name: 'CI', scopes: ['nope'] })).status).toBe(400);
    expect(db.apiCredential.create).not.toHaveBeenCalled();

    beyond = ['publish'];
    const res = await post({ name: 'CI', scopes: ['publish'] });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'scopes_forbidden', scopes: ['publish'] });
    expect(db.apiCredential.create).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('rotates a credential: new secret once, old key revoked, audit has no secret', async () => {
    db.apiCredential.findFirst.mockResolvedValue({
      id: 'old',
      name: 'CI',
      scopes: ['read', 'publish'],
      projectId: 'p1',
      sourceLanguage: 'en',
      expiresAt: null,
    });
    const res = await post({ action: 'rotate', id: 'old' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.key).toMatch(/^sk_[0-9a-f]{32}$/);
    expect(body.rotatedFrom).toBe('old');
    expect(body.id).toBe('c-new');
    const stored = db.apiCredential.create.mock.calls[0][0].data;
    expect(stored.key).toMatch(/^sha256\$/);
    expect(stored.projectId).toBe('p1');
    expect(stored.createdById).toBe('u1');
    expect(stored.scopes).toEqual(['read', 'publish']);
    expect(db.apiCredential.update).toHaveBeenCalledWith({
      where: { id: 'old' },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.keys.rotate',
        meta: expect.objectContaining({
          kind: 'credential',
          credentialId: 'old',
          replacementId: 'c-new',
        }),
      }),
    );
    expect(JSON.stringify(audit.mock.calls)).not.toContain(body.key);
  });

  it('does not rotate a missing credential', async () => {
    const res = await post({ action: 'rotate', id: 'missing' });
    expect(res.status).toBe(404);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('refuses to rotate a credential into scopes the member cannot grant', async () => {
    beyond = ['publish'];
    db.apiCredential.findFirst.mockResolvedValue({
      id: 'old',
      name: 'CI',
      scopes: ['publish'],
      projectId: null,
      sourceLanguage: 'en',
      expiresAt: null,
    });
    expect((await post({ action: 'rotate', id: 'old' })).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rotates the legacy organization secret for an owner and stores the hash', async () => {
    const res = await post({ action: 'rotate', which: 'secret' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.apiKey).toMatch(/^sk_[0-9a-f]{32}$/);
    expect(body.publicApiKey).toBeNull();
    const data = db.organization.update.mock.calls[0][0].data;
    expect(data.apiKey).toMatch(/^sha256\$[0-9a-f]{64}$/);
    expect(data.apiKeyPreview).toBe(body.apiKey.slice(0, 6) + '…' + body.apiKey.slice(-4));
    expect(JSON.stringify(audit.mock.calls)).not.toContain(body.apiKey);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.keys.rotate',
        meta: expect.objectContaining({ kind: 'legacy', which: 'secret', rotatedSecret: true }),
      }),
    );
  });

  it('lets a developer manage credentials but not the organization-wide keys', async () => {
    role = 'developer';
    expect((await post({ action: 'rotate', which: 'public' })).status).toBe(403);
    expect(db.organization.update).not.toHaveBeenCalled();

    const res = await post({ name: 'Dev', scopes: ['read'] });
    expect(res.status).toBe(200);
    expect((await res.json()).key).toMatch(/^sk_/);
  });

  it('refuses a translator', async () => {
    role = 'translator';
    expect((await post({ name: 'X', scopes: ['read'] })).status).toBe(403);
    expect(db.apiCredential.create).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/org/keys', () => {
  it('revokes a credential and audits it', async () => {
    db.apiCredential.findFirst.mockResolvedValue({ id: 'c1', revokedAt: null, name: 'CI' });
    const res = await DELETE(new Request('http://x/api/org/keys?id=c1', { method: 'DELETE' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, revoked: true });
    expect(db.apiCredential.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org.keys.revoke',
        meta: expect.objectContaining({ credentialId: 'c1', name: 'CI', organizationId: 'o1' }),
      }),
    );
  });

  it('does not audit a second time when the key is already revoked', async () => {
    db.apiCredential.findFirst.mockResolvedValue({
      id: 'c1',
      revokedAt: new Date(),
      name: 'CI',
    });
    const res = await DELETE(new Request('http://x/api/org/keys?id=c1', { method: 'DELETE' }));
    expect(await res.json()).toMatchObject({ ok: true, already: true });
    expect(db.apiCredential.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('404 when the key is not in this organization, 400 without an id, 403 for a viewer', async () => {
    expect((await DELETE(new Request('http://x/api/org/keys?id=nope'))).status).toBe(404);
    expect((await DELETE(new Request('http://x/api/org/keys'))).status).toBe(400);
    expect(audit).not.toHaveBeenCalled();
    role = 'viewer';
    expect((await DELETE(new Request('http://x/api/org/keys?id=c1'))).status).toBe(403);
  });
});
