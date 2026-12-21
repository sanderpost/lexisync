import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = {
  organization: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
};
const requireSessionAccess = vi.fn();

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/authz', () => ({
  requireSessionAccess: (...args: unknown[]) => requireSessionAccess(...args),
  forbidden: () => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
}));

const { PATCH } = await import('./route');

function makeAuth(canManage: boolean) {
  return {
    organizationId: 'org-1',
    access: {
      can: (perm: string) => perm === 'org.manage' && canManage,
    },
  };
}

describe('PATCH /api/org (org slug update)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('forbids members without org.manage from changing slug', async () => {
    requireSessionAccess.mockResolvedValue(makeAuth(false));
    const res = await PATCH(
      new Request('http://localhost/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'new-slug' }),
      }),
    );
    expect(res!.status).toBe(403);
    expect(db.organization.update).not.toHaveBeenCalled();
  });

  it('returns 400 on invalid slug format', async () => {
    requireSessionAccess.mockResolvedValue(makeAuth(true));
    const res = await PATCH(
      new Request('http://localhost/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'Invalid_Slug!' }),
      }),
    );
    expect(res!.status).toBe(400);
    const body = await res!.json();
    expect(body.code).toBe('slug_invalid_format');
  });

  it('returns 409 when slug is already taken by another org', async () => {
    requireSessionAccess.mockResolvedValue(makeAuth(true));
    db.organization.findFirst.mockResolvedValue({ id: 'org-2' });
    const res = await PATCH(
      new Request('http://localhost/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'taken-org' }),
      }),
    );
    expect(res!.status).toBe(409);
    const body = await res!.json();
    expect(body.code).toBe('slug_taken');
    expect(db.organization.update).not.toHaveBeenCalled();
  });

  it('returns 409 on Prisma P2002 unique constraint race condition', async () => {
    requireSessionAccess.mockResolvedValue(makeAuth(true));
    db.organization.findFirst.mockResolvedValue(null);
    db.organization.update.mockRejectedValue({ code: 'P2002' });
    const res = await PATCH(
      new Request('http://localhost/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'race-slug' }),
      }),
    );
    expect(res!.status).toBe(409);
    const body = await res!.json();
    expect(body.code).toBe('slug_taken');
  });

  it('updates slug and returns sanitized org payload on success', async () => {
    requireSessionAccess.mockResolvedValue(makeAuth(true));
    db.organization.findFirst.mockResolvedValue(null);
    db.organization.update.mockResolvedValue({
      id: 'org-1',
      name: 'Acme',
      slug: 'acme-nl',
      apiKeyPreview: 'sk_abc…1234',
      publicApiKey: null,
      publicApiKeyPreview: null,
    });
    const res = await PATCH(
      new Request('http://localhost/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'acme-nl' }),
      }),
    );
    expect(res!.status).toBe(200);
    const body = await res!.json();
    expect(body.slug).toBe('acme-nl');
    expect(db.organization.update).toHaveBeenCalledWith({
      where: { id: 'org-1' },
      data: { slug: 'acme-nl' },
    });
  });
});
