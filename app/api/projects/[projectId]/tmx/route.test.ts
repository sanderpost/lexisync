import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashTmSource } from '@/lib/i18n-intelligence/tm';

const auth = vi.hoisted(() => ({
  manage: true,
  fail: null as { error: string; status: number } | null,
}));
const db = vi.hoisted(() => {
  const store = {
    project: { findFirst: vi.fn() },
    projectLanguage: { findMany: vi.fn() },
    translationMemoryEntry: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  store.$transaction.mockImplementation(async (fn: (tx: typeof store) => Promise<unknown>) =>
    fn(store),
  );
  return store;
});

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: async () =>
    auth.fail ?? {
      project: { id: 'p1', organizationId: 'o1' },
      organizationId: 'o1',
      access: {
        can: (action: string) => action === 'read' || (action === 'project.manage' && auth.manage),
      },
      actor: { userId: 'u1', email: 'a@b.nl', userEmail: 'a@b.nl' },
    },
}));

const { GET, POST } = await import('./route');
const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

const tmx = `<?xml version="1.0"?><tmx version="1.4"><header srclang="en"/><body>
<tu><tuv xml:lang="en"><seg>Hello</seg></tuv><tuv xml:lang="nl"><seg>Hallo</seg></tuv></tu>
<tu><tuv xml:lang="en"><seg>Hello</seg></tuv><tuv xml:lang="nl"><seg>Hoi</seg></tuv></tu>
<tu><tuv xml:lang="en"><seg>Bye</seg></tuv><tuv xml:lang="nl"><seg>Doei</seg></tuv></tu>
<tu><tuv xml:lang="en"><seg>Only</seg></tuv><tuv xml:lang="fr"><seg>Seul</seg></tuv></tu>
</body></tmx>`;

const post = (body: unknown, manage = true) => {
  auth.manage = manage;
  auth.fail = null;
  return POST(
    new Request('http://x/api/projects/p1/tmx', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    ctx,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.manage = true;
  auth.fail = null;
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
  db.project.findFirst.mockResolvedValue({ sourceLanguage: 'en', referenceLng: 'en' });
  db.projectLanguage.findMany.mockResolvedValue([{ code: 'en' }, { code: 'nl' }]);
  db.translationMemoryEntry.findMany.mockResolvedValue([
    {
      id: 'e1',
      sourceLanguage: 'en',
      targetLanguage: 'nl',
      sourceHash: hashTmSource('Hello'),
      targetText: 'Hallo',
    },
  ]);
  db.translationMemoryEntry.createMany.mockResolvedValue({ count: 1 });
  db.translationMemoryEntry.update.mockResolvedValue({});
  db.auditLog.create.mockResolvedValue({ id: 'log' });
});

describe('POST /api/projects/:id/tmx', () => {
  it('previews new, duplicate and conflict counts and writes nothing', async () => {
    const res = await post({ content: tmx, mode: 'preview' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.counts).toEqual({ new: 1, duplicate: 1, conflict: 1, unmapped: 1, invalid: 0 });
    expect(body.unmappedLanguages).toEqual(['fr']);
    expect(body.mode).toBe('preview');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('imports in one batch and writes one audit row', async () => {
    const res = await post({ content: tmx, mode: 'import', conflict: 'overwrite' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.created).toBe(1);
    expect(body.updated).toBe(1);
    expect(db.translationMemoryEntry.createMany).toHaveBeenCalledTimes(1);
    const created = db.translationMemoryEntry.createMany.mock.calls[0][0].data[0];
    expect(created).toMatchObject({
      organizationId: 'o1',
      projectId: 'p1',
      sourceText: 'Bye',
      targetText: 'Doei',
      confidence: 'exact',
    });
    expect(db.translationMemoryEntry.update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: expect.objectContaining({ targetText: 'Hoi', approvedRevisionId: null }),
    });
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'tm.import',
      actorUserId: 'u1',
      actorEmail: 'a@b.nl',
    });
    expect(JSON.stringify(db.auditLog.create.mock.calls)).not.toContain('Doei');
  });

  it('does not overwrite a conflict when the caller skips conflicts', async () => {
    const res = await post({ content: tmx, mode: 'import', conflict: 'skip' });
    expect((await res.json()).updated).toBe(0);
    expect(db.translationMemoryEntry.update).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('refuses an import without project.manage before it parses', async () => {
    const res = await post(
      { content: '<!DOCTYPE x [<!ENTITY a "b">]><tmx/>', mode: 'import' },
      false,
    );
    expect(res.status).toBe(403);
    expect(db.translationMemoryEntry.findMany).not.toHaveBeenCalled();
  });

  it('refuses a document type and an unauthorized caller', async () => {
    const bad = await post({
      content: '<!DOCTYPE x [<!ENTITY a "b">]><tmx/>',
      mode: 'preview',
    });
    expect(bad.status).toBe(400);
    auth.fail = { error: 'Unauthorized', status: 401 };
    expect((await POST(new Request('http://x'), ctx)).status).toBe(401);
  });
});

describe('GET /api/projects/:id/tmx', () => {
  it('exports this project only', async () => {
    db.translationMemoryEntry.findMany.mockResolvedValue([
      { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hello', targetText: 'Hallo' },
    ]);
    const res = await GET(new Request('http://x/api/projects/p1/tmx'), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/xml');
    const xml = await res.text();
    expect(xml).toContain('version="1.4"');
    expect(xml).toContain('Hallo');
    expect(db.translationMemoryEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'o1', projectId: 'p1' } }),
    );
  });
});
