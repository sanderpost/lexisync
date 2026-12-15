import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = {
  membership: { findUnique: async () => ({ role: 'owner', languages: [] }) },
  project: { findFirst: vi.fn() },
  projectLanguage: { upsert: vi.fn() },
  translation: { findUniqueOrThrow: vi.fn() },
};
const write = vi.fn();

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: 'o1', isLoggedIn: true, userId: 'u1' }),
}));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: async () => null }));
vi.mock('@/lib/revisions', () => ({
  ensureKey: async () => ({ keyId: 'k1', namespaceId: 'ns1' }),
  writeTranslationValue: write,
  RevisionConflictError: class extends Error {},
  currentRevisionState: vi.fn(),
}));

const patch = (body: unknown) =>
  new Request('http://x/api/catalog', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const body = {
  projectId: 'p1',
  namespace: 'common',
  identifier: 'a',
  languageCode: 'nl',
  value: 'Hoi',
};

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findFirst.mockResolvedValue({ id: 'p1', referenceLng: 'en' });
  db.translation.findUniqueOrThrow.mockResolvedValue({ id: 't1', contentStatus: 'draft' });
  write.mockResolvedValue({ translationId: 't1', revisionId: 'r1', changed: true, staleMarked: 0 });
});

describe('PATCH /api/catalog contentStatus', () => {
  it('passes a draft status to the write path', async () => {
    const { PATCH } = await import('./route');
    const res = await PATCH(patch({ ...body, contentStatus: 'draft' }));
    expect(res.status).toBe(200);
    expect(write.mock.calls[0][0]).toMatchObject({ value: 'Hoi', contentStatus: 'draft' });
    expect((await res.json()).contentStatus).toBe('draft');
  });

  it('without contentStatus the write is unchanged (CLI / API clients)', async () => {
    const { PATCH } = await import('./route');
    await PATCH(patch(body));
    expect(write.mock.calls[0][0]).not.toHaveProperty('contentStatus');
  });

  it('rejects other statuses with 400', async () => {
    const { PATCH } = await import('./route');
    const res = await PATCH(patch({ ...body, contentStatus: 'archived' }));
    expect(res.status).toBe(400);
    expect(write).not.toHaveBeenCalled();
  });
});
