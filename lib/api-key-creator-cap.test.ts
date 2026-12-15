/** P2-02: an API credential never does more than the member who created it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  apiCredential: { findFirst: vi.fn(), update: vi.fn() },
  membership: { findUnique: vi.fn() },
  organization: { findFirst: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const { getOrganizationByKey } = await import('./auth');

const cred = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  scopes: ['read', 'source:write', 'translation:write', 'publish', 'mcp'],
  sourceLanguage: 'en',
  createdById: 'u1',
  organization: { id: 'o1', apiKey: 'h', publicApiKey: null, name: 'Acme', slug: 'acme' },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.apiCredential.update.mockResolvedValue({});
});

describe('API key scopes are capped by the creator', () => {
  it("a translator's key can read and translate, and nothing else; it keeps their languages", async () => {
    db.apiCredential.findFirst.mockResolvedValue(cred());
    db.membership.findUnique.mockResolvedValue({ role: 'translator', languages: ['nl'] });
    const org = await getOrganizationByKey('sk_x');
    expect(org!.scopes).toEqual(['read', 'translation:write', 'mcp']);
    expect(org!.creator).toEqual({ role: 'translator', languages: ['nl'] });
    expect(db.membership.findUnique).toHaveBeenCalledWith({
      where: { userId_organizationId: { userId: 'u1', organizationId: 'o1' } },
      select: { role: true, languages: true },
    });
  });

  it("follows the role as it is now: a viewer's key only reads; a developer keeps all", async () => {
    db.apiCredential.findFirst.mockResolvedValue(cred());
    db.membership.findUnique.mockResolvedValue({ role: 'viewer', languages: [] });
    expect((await getOrganizationByKey('sk_x'))!.scopes).toEqual(['read', 'mcp']);
    db.membership.findUnique.mockResolvedValue({ role: 'developer', languages: [] });
    expect((await getOrganizationByKey('sk_x'))!.scopes).toHaveLength(5);
    db.membership.findUnique.mockResolvedValue({ role: 'member', languages: [] });
    expect((await getOrganizationByKey('sk_x'))!.creator!.role).toBe('manager');
  });

  it('a creator who is no longer a member, or has an unknown role, leaves the key without scopes', async () => {
    db.apiCredential.findFirst.mockResolvedValue(cred());
    db.membership.findUnique.mockResolvedValue(null);
    const gone = await getOrganizationByKey('sk_x');
    expect(gone!.scopes).toEqual([]);
    expect(gone!.creator).toEqual({ role: null, languages: [] });
    db.membership.findUnique.mockResolvedValue({ role: 'mystery', languages: [] });
    expect((await getOrganizationByKey('sk_x'))!.scopes).toEqual([]);
  });

  it('credentials without a creator and the legacy key are limited by their scopes only', async () => {
    db.apiCredential.findFirst.mockResolvedValue(
      cred({ createdById: null, scopes: ['read', 'publish'] }),
    );
    const org = await getOrganizationByKey('sk_x');
    expect(org!.scopes).toEqual(['read', 'publish']);
    expect(org!.creator).toBeNull();
    expect(db.membership.findUnique).not.toHaveBeenCalled();
    db.apiCredential.findFirst.mockResolvedValue(null);
    db.organization.findFirst.mockResolvedValue({
      id: 'o1',
      apiKey: 'h',
      publicApiKey: null,
      name: 'A',
      slug: 'a',
    });
    const legacy = await getOrganizationByKey('sk_legacy');
    expect(legacy!.legacyKey).toBe(true);
    expect(legacy!.creator).toBeUndefined();
  });
});
