import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  apiCredential: { findFirst: vi.fn(), update: vi.fn() },
  organization: { findFirst: vi.fn() },
  membership: { findUnique: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));

const { getOrganizationByKey } = await import('./auth');

beforeEach(() => {
  vi.clearAllMocks();
  db.apiCredential.update.mockResolvedValue({});
  db.apiCredential.findFirst.mockResolvedValue({
    id: 'c1',
    scopes: ['read', 'mcp'],
    sourceLanguage: 'en',
    createdById: 'creator-1',
    organization: { id: 'o1', apiKey: 'h', publicApiKey: 'p', name: 'Acme', slug: 'acme' },
  });
  db.membership.findUnique.mockResolvedValue({ role: 'owner', languages: [] });
});

describe('API keys and two-factor (P2-08)', () => {
  it('accepts a key without reading whether the creator has TOTP', async () => {
    const org = await getOrganizationByKey('sk_live_example');
    expect(org).toMatchObject({ id: 'o1', credentialId: 'c1', legacyKey: false });
    const selects = [
      db.apiCredential.findFirst.mock.calls[0][0].include,
      db.membership.findUnique.mock.calls[0][0].select,
      db.apiCredential.update.mock.calls[0][0].data,
    ];
    expect(JSON.stringify(selects)).not.toContain('totp');
  });
});
