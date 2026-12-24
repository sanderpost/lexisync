import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  project: { findUniqueOrThrow: vi.fn() },
  key: { findMany: vi.fn(), update: vi.fn() },
};
const auth = vi.fn();
const bulkReview = vi.fn();
const write = vi.fn();
const createJob = vi.fn();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/review', () => ({ bulkReview: (o: unknown) => bulkReview(o) }));
vi.mock('@/lib/revisions', () => ({ writeTranslationValue: (o: unknown) => write(o) }));
vi.mock('@/lib/i18n-intelligence/jobs', () => ({
  createTranslateJob: (o: unknown) => createJob(o),
}));

const { POST } = await import('./route');
const { EDITOR_JOB_SEGMENT } = await import('@/lib/editor-v2/limits');

const call = (body: unknown) =>
  POST(
    new Request('http://x', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ projectId: 'p1' }) },
  );

const t = (languageCode: string, value: string, contentStatus = 'active') => ({
  languageCode,
  value,
  contentStatus,
});
const KEYS = [
  {
    id: 'a',
    tags: ['ui'],
    maxLength: null,
    translations: [t('en', 'Hi {{n}}'), t('nl', 'Hoi {{n}}'), t('de', 'Hallo')],
  },
  { id: 'b', tags: [], maxLength: null, translations: [t('en', 'Bye'), t('nl', 'Doei', 'draft')] },
  { id: 'c', tags: [], maxLength: null, translations: [t('en', '')] },
];
const P = (keyId: string, lang: string) => ({ keyId, lang });

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({
    access: ALLOW,
    organizationId: 'o1',
    actor: { userId: 'u1', email: 'a@b' },
  });
  db.project.findUniqueOrThrow.mockResolvedValue({ referenceLng: 'en' });
  db.key.findMany.mockResolvedValue(KEYS);
  bulkReview.mockImplementation(async (o: any) => ({ ok: o.filter.pairs.length, failed: 0 }));
});

describe('POST /api/projects/:id/bulk (ED-11)', () => {
  it('approve: only the selected pairs, skipping error rows, approving drafts (BUG-04), clearing stale', async () => {
    const res = await call({
      action: 'approve',
      pairs: [P('a', 'nl'), P('a', 'de'), P('b', 'nl'), P('a', 'en'), P('zzz', 'nl')],
    });
    const body = await res.json();
    expect(body).toEqual({
      done: 2,
      failed: 0,
      skippedErrors: 1,
      skipped: 2,
      pairs: [P('a', 'nl'), P('b', 'nl')],
    });
    expect(bulkReview).toHaveBeenCalledWith({
      projectId: 'p1',
      action: 'approve',
      filter: {
        pairs: [
          { keyId: 'a', languageCode: 'nl' },
          { keyId: 'b', languageCode: 'nl' },
        ],
      },
      actor: { userId: 'u1', email: 'a@b' },
      limit: 2,
      clearStale: true,
    });
    // Keys are scoped to the project.
    expect(db.key.findMany.mock.calls[0][0].where.namespace).toEqual({ projectId: 'p1' });
  });

  it('BUG-04: bulk approve of a non-empty draft approves it', async () => {
    const body = await (await call({ action: 'approve', pairs: [P('b', 'nl')] })).json();
    expect(body).toMatchObject({ done: 1, skipped: 0, pairs: [P('b', 'nl')] });
    expect(bulkReview).toHaveBeenCalledTimes(1);
  });

  it('approve with nothing approvable does not call bulkReview', async () => {
    const body = await (await call({ action: 'approve', pairs: [P('c', 'nl')] })).json();
    expect(body).toMatchObject({ done: 0, skipped: 1 });
    expect(bulkReview).not.toHaveBeenCalled();
  });

  it('reopen: pairs with a row', async () => {
    const body = await (
      await call({ action: 'reopen', pairs: [P('a', 'nl'), P('c', 'nl')] })
    ).json();
    expect(body).toEqual({ done: 1, failed: 0, skipped: 1, pairs: [P('a', 'nl')] });
    db.key.findMany.mockResolvedValueOnce([KEYS[2]]);
    expect(await (await call({ action: 'reopen', pairs: [P('c', 'nl')] })).json()).toMatchObject({
      done: 0,
    });
  });

  it('copy source and clear write one revision per changed pair', async () => {
    const copy = await (
      await call({ action: 'copySource', pairs: [P('a', 'nl'), P('b', 'fr'), P('c', 'nl')] })
    ).json();
    expect(copy).toEqual({
      done: 2,
      skipped: 1,
      pairs: [
        { keyId: 'a', lang: 'nl', value: 'Hi {{n}}' },
        { keyId: 'b', lang: 'fr', value: 'Bye' },
      ],
    });
    expect(write.mock.calls[0][0]).toMatchObject({
      keyId: 'a',
      languageCode: 'nl',
      value: 'Hi {{n}}',
      origin: 'human',
      provenance: { bulk: 'copySource' },
    });
    write.mockClear();
    const clear = await (
      await call({ action: 'clear', pairs: [P('a', 'de'), P('c', 'nl')] })
    ).json();
    expect(clear).toMatchObject({ done: 1, skipped: 1 });
    expect(write.mock.calls[0][0]).toMatchObject({ value: '', provenance: { bulk: 'clear' } });
  });

  it('tag: once per key, only when missing', async () => {
    const body = await (
      await call({ action: 'tag', tag: 'UI', pairs: [P('a', 'nl'), P('a', 'de'), P('b', 'nl')] })
    ).json();
    expect(body).toEqual({ done: 1, keyIds: ['b'] });
    expect(db.key.update).toHaveBeenCalledTimes(1);
    expect(db.key.update).toHaveBeenCalledWith({ where: { id: 'b' }, data: { tags: ['ui'] } });
  });

  it('ai: one job with exactly the pairs, as Drafts; 403 when AI is off', async () => {
    createJob.mockResolvedValueOnce({ jobId: 'j1', status: 'queued', itemCount: 1 });
    const body = await (
      await call({ action: 'ai', pairs: [P('a', 'fr'), P('b', 'fr'), P('a', 'en')] })
    ).json();
    expect(body).toEqual({ jobId: 'j1', status: 'queued', itemCount: 1, skipped: 2 });
    expect(createJob.mock.calls[0][0]).toMatchObject({
      organizationId: 'o1',
      projectId: 'p1',
      pairs: [
        { keyId: 'a', languageCode: 'fr' },
        { keyId: 'b', languageCode: 'fr' },
      ],
      writeAsDraft: true,
      segmentLimit: EDITOR_JOB_SEGMENT,
    });
    createJob.mockRejectedValueOnce(new Error('ai_disabled_by_platform_admin'));
    expect((await call({ action: 'ai', pairs: [P('a', 'fr')] })).status).toBe(403);
    createJob.mockRejectedValueOnce(new Error('boom'));
    expect((await call({ action: 'ai', pairs: [P('a', 'fr')] })).status).toBe(500);
  });

  it('auth, validation, reference fallback', async () => {
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await call({ action: 'clear', pairs: [P('a', 'nl')] })).status).toBe(401);
    expect((await call('nope')).status).toBe(400);
    expect((await call({ action: 'clear', pairs: [] })).status).toBe(400);
    db.project.findUniqueOrThrow.mockResolvedValueOnce({ referenceLng: null });
    expect(await (await call({ action: 'clear', pairs: [P('a', 'en')] })).json()).toMatchObject({
      done: 0,
      skipped: 1,
    });
  });
});
