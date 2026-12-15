import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = {
  key: { findFirst: vi.fn() },
  keyComment: {
    findMany: vi.fn(),
    create: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  membership: { findUnique: vi.fn() },
};
const auth = vi.fn();
const hooks = vi.fn();
const mentions = vi.fn();
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/webhooks', () => ({
  dispatchWebhooks: (...a: unknown[]) => hooks(...a),
}));

vi.mock('@/lib/notification-events', () => ({
  notifyMentions: (...a: unknown[]) => mentions(...a),
}));

const { GET, POST, PATCH, DELETE } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };
const req = (method: string, b: unknown) =>
  new Request('http://x', { method, body: typeof b === 'string' ? b : JSON.stringify(b) });

const KEY = { id: 'k1', identifier: 'title', namespace: { name: 'common' } };
const row = (o: Partial<any> = {}) => ({
  id: 'c1',
  keyId: 'k1',
  languageCode: null,
  body: 'Wat betekent dit?',
  authorUserId: 'u1',
  resolvedAt: null,
  editedAt: null,
  createdAt: new Date('2026-12-06T10:00:00Z'),
  author: { id: 'u1', name: 'Sander', email: 's@x.nl' },
  ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({
    access: ALLOW,
    organizationId: 'o1',
    actor: { userId: 'u1', email: 's@x.nl' },
  });
  db.key.findFirst.mockResolvedValue(KEY);
  db.membership.findUnique.mockResolvedValue({ role: 'member' });
  db.keyComment.delete.mockResolvedValue({ id: 'c1' });
});

describe('comments route (ED-17)', () => {
  it('auth and validation errors', async () => {
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await GET(new Request('http://x/?keyId=k1'), ctx)).status).toBe(401);
    expect((await GET(new Request('http://x/'), ctx)).status).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await GET(new Request('http://x/?keyId=nope'), ctx)).status).toBe(404);
    auth.mockResolvedValueOnce({ error: 'Not found', status: 404 });
    expect((await POST(req('POST', {}), ctx)).status).toBe(404);
    expect((await POST(req('POST', 'not json'), ctx)).status).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await POST(req('POST', { keyId: 'x', body: 'a' }), ctx)).status).toBe(404);
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await PATCH(req('PATCH', {}), ctx)).status).toBe(401);
    expect((await PATCH(req('PATCH', { commentId: 'c1' }), ctx)).status).toBe(400);
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(401);
    expect((await DELETE(new Request('http://x/'), ctx)).status).toBe(400);
  });

  it('GET lists the thread with "mine"', async () => {
    db.keyComment.findMany.mockResolvedValue([
      row(),
      row({ id: 'c2', authorUserId: 'u2', author: null, languageCode: 'nl' }),
    ]);
    const res = await GET(new Request('http://x/?keyId=k1'), ctx);
    const body = await res.json();
    expect(db.keyComment.findMany.mock.calls[0][0].where).toEqual({ projectId: 'p1', keyId: 'k1' });
    expect(
      body.comments.map((c: any) => [c.id, c.mine, c.canDelete, c.author?.email ?? null]),
    ).toEqual([
      ['c1', true, true, 's@x.nl'],
      ['c2', false, false, null],
    ]);
    expect(body.comments[0].createdAt).toBe('2026-12-06T10:00:00.000Z');
  });

  it('POST creates with the session user and fires the comment webhook', async () => {
    db.keyComment.create.mockResolvedValue(row({ languageCode: 'nl' }));
    const res = await POST(req('POST', { keyId: 'k1', languageCode: 'nl', body: ' Hoi ' }), ctx);
    expect(res.status).toBe(201);
    expect(db.keyComment.create.mock.calls[0][0].data).toEqual({
      projectId: 'p1',
      keyId: 'k1',
      languageCode: 'nl',
      body: 'Hoi',
      authorUserId: 'u1',
    });
    expect(hooks).toHaveBeenCalledWith('p1', 'comment', {
      action: 'created',
      commentId: 'c1',
      keyId: 'k1',
      key: 'title',
      namespace: 'common',
      languageCode: 'nl',
      body: 'Wat betekent dit?',
      actorEmail: 's@x.nl',
    });
  });

  it('POST hands the new comment to the mention notifier', async () => {
    db.keyComment.create.mockResolvedValue(row({ id: 'c9', body: 'Kijk even @ann' }));
    const r = await POST(req('POST', { keyId: 'k1', body: 'Kijk even @ann' }), ctx);
    expect(r.status).toBe(201);
    expect(mentions).toHaveBeenCalledWith({
      projectId: 'p1',
      organizationId: 'o1',
      body: 'Kijk even @ann',
      authorUserId: 'u1',
      authorLabel: 'Sander',
      keyIdentifier: 'title',
      commentId: 'c9',
    });
  });

  it('PATCH: only the author edits; anyone resolves/reopens', async () => {
    const existing = { authorUserId: 'u2', key: KEY };
    db.keyComment.findFirst.mockResolvedValueOnce(null);
    expect((await PATCH(req('PATCH', { commentId: 'x', resolved: true }), ctx)).status).toBe(404);
    db.keyComment.findFirst.mockResolvedValue(existing);
    expect((await PATCH(req('PATCH', { commentId: 'c1', body: 'b' }), ctx)).status).toBe(403);
    auth.mockResolvedValueOnce({ actor: { userId: null, email: null } });
    expect((await PATCH(req('PATCH', { commentId: 'c1', body: 'b' }), ctx)).status).toBe(403);
    db.keyComment.update.mockResolvedValue(row({ resolvedAt: new Date() }));
    const res = await PATCH(req('PATCH', { commentId: 'c1', resolved: true }), ctx);
    expect(res.status).toBe(200);
    expect(db.keyComment.update.mock.calls[0][0].data.resolvedAt).toBeInstanceOf(Date);
    expect(hooks.mock.calls[0][2].action).toBe('resolved');
    db.keyComment.findFirst.mockResolvedValue({ ...existing, authorUserId: 'u1' });
    db.keyComment.update.mockResolvedValue(row({ body: 'Nieuw', editedAt: new Date() }));
    const ed = await (await PATCH(req('PATCH', { commentId: 'c1', body: 'Nieuw' }), ctx)).json();
    expect(ed.comment.body).toBe('Nieuw');
    expect(ed.comment.editedAt).not.toBeNull();
    expect(hooks.mock.calls[1][2].action).toBe('edited');
  });

  it('DELETE hard-deletes: author or org admin, webhook includes body and actorEmail', async () => {
    db.keyComment.findFirst.mockResolvedValueOnce(null);
    expect((await DELETE(new Request('http://x/?commentId=nope'), ctx)).status).toBe(404);

    const existing = {
      id: 'c1',
      keyId: 'k1',
      languageCode: 'nl',
      body: 'Wat betekent dit?',
      authorUserId: 'u2',
      key: KEY,
    };
    db.keyComment.findFirst.mockResolvedValue(existing);
    // Member, not the author → 403
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(403);
    expect(db.keyComment.delete).not.toHaveBeenCalled();

    // Org admin may delete any comment.
    db.membership.findUnique.mockResolvedValueOnce({ role: 'admin' });
    const admin = await DELETE(new Request('http://x/?commentId=c1'), ctx);
    expect(admin.status).toBe(200);
    expect(await admin.json()).toEqual({ ok: true });
    expect(db.keyComment.delete.mock.calls[0][0]).toEqual({ where: { id: 'c1' } });
    expect(hooks).toHaveBeenCalledWith('p1', 'comment', {
      action: 'deleted',
      commentId: 'c1',
      keyId: 'k1',
      key: 'title',
      namespace: 'common',
      languageCode: 'nl',
      body: 'Wat betekent dit?',
      actorEmail: 's@x.nl',
    });

    // Owner may delete any; author (member) may delete their own.
    db.membership.findUnique.mockResolvedValueOnce({ role: 'owner' });
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(200);
    db.keyComment.findFirst.mockResolvedValue({ ...existing, authorUserId: 'u1' });
    db.membership.findUnique.mockResolvedValueOnce({ role: 'member' });
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(200);

    // No membership and not the author → 403
    db.keyComment.findFirst.mockResolvedValue(existing);
    db.membership.findUnique.mockResolvedValueOnce(null);
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(403);

    // No userId / org → treated as a member (cannot delete others).
    auth.mockResolvedValueOnce({ organizationId: 'o1', actor: { userId: null, email: null } });
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(403);
    auth.mockResolvedValueOnce({ organizationId: '', actor: { userId: 'u1', email: 's@x.nl' } });
    expect((await DELETE(new Request('http://x/?commentId=c1'), ctx)).status).toBe(403);
  });
});
