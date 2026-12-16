import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  manage: true,
  fail: null as { error: string; status: number } | null,
}));
const db = vi.hoisted(() => {
  const store = {
    project: { findFirst: vi.fn() },
    projectLanguage: { findMany: vi.fn() },
    glossaryTerm: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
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

const csv = [
  'sourceTerm,languageCode,targetTerm,kind',
  'Save,nl,Opslaan,required',
  'Save,nl,Bewaren,preferred',
  'Open,nl,Openen,preferred',
  'Open,fr,Ouvrir,preferred',
].join('\n');

const post = (body: unknown, manage = true) => {
  auth.manage = manage;
  auth.fail = null;
  return POST(
    new Request('http://x/api/projects/p1/glossary-file', {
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
  db.glossaryTerm.findMany.mockResolvedValue([
    {
      id: 'g1',
      sourceTerm: 'Save',
      languageCode: 'nl',
      targetTerm: 'Opslaan',
      kind: 'required',
      caseSensitive: false,
      notes: null,
      enabled: true,
    },
  ]);
  db.glossaryTerm.createMany.mockResolvedValue({ count: 1 });
  db.glossaryTerm.update.mockResolvedValue({});
  db.auditLog.create.mockResolvedValue({ id: 'log' });
});

describe('POST /api/projects/:id/glossary-file', () => {
  it('previews new, duplicate and conflict counts and writes nothing', async () => {
    const res = await post({ content: csv, mode: 'preview' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.format).toBe('csv');
    expect(body.counts).toEqual({ new: 1, duplicate: 1, conflict: 1, unmapped: 1, invalid: 0 });
    expect(body.unmappedLanguages).toEqual(['fr']);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('imports in one batch and writes one audit row', async () => {
    const res = await post({ content: csv, mode: 'import', conflict: 'overwrite' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.created).toBe(1);
    expect(body.updated).toBe(1);
    const created = db.glossaryTerm.createMany.mock.calls[0][0].data[0];
    expect(created).toMatchObject({ projectId: 'p1', sourceTerm: 'Open', targetTerm: 'Openen' });
    expect(db.glossaryTerm.update).toHaveBeenCalledWith({
      where: { id: 'g1' },
      data: expect.objectContaining({ targetTerm: 'Bewaren', kind: 'preferred' }),
    });
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'glossary.import',
      actorUserId: 'u1',
    });
  });

  it('reads TBX, detected from the content or named by format', async () => {
    const tbx =
      '<tbx><text><body><termEntry><langSec xml:lang="en"><termSec><term>Close</term></termSec></langSec><langSec xml:lang="nl"><termSec><term>Sluiten</term></termSec></langSec></termEntry></body></text></tbx>';
    const res = await post({ content: tbx, mode: 'preview' });
    const body = await res.json();
    expect(body.format).toBe('tbx');
    expect(body.counts.new).toBe(1);
    const named = await post({ content: csv, format: 'tbx', mode: 'preview' });
    expect(named.status).toBe(400);
    const bad = await post({ content: csv, format: 'xlsx', mode: 'preview' });
    expect(bad.status).toBe(400);
  });

  it('refuses an import without project.manage, a document type and an unauthorized caller', async () => {
    expect((await post({ content: csv, mode: 'import' }, false)).status).toBe(403);
    expect(db.glossaryTerm.findMany).not.toHaveBeenCalled();
    const bad = await post({ content: '<!DOCTYPE x [<!ENTITY a "b">]><tbx/>', mode: 'preview' });
    expect(bad.status).toBe(400);
    auth.fail = { error: 'Unauthorized', status: 401 };
    expect((await POST(new Request('http://x', { method: 'POST' }), ctx)).status).toBe(401);
  });
});

describe('GET /api/projects/:id/glossary-file', () => {
  beforeEach(() => {
    db.glossaryTerm.findMany.mockResolvedValue([
      {
        id: 'g1',
        sourceTerm: 'Save',
        languageCode: 'nl',
        targetTerm: 'Opslaan',
        kind: 'required',
        caseSensitive: false,
        notes: null,
        enabled: true,
      },
    ]);
  });

  it('exports CSV by default and TBX on request, for this project only', async () => {
    const res = await GET(new Request('http://x/api/projects/p1/glossary-file'), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('glossary.csv');
    expect(await res.text()).toContain('Save,nl,Opslaan,required');
    expect(db.glossaryTerm.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: 'p1' } }),
    );

    const tbx = await GET(new Request('http://x/api/projects/p1/glossary-file?format=tbx'), ctx);
    expect(tbx.headers.get('content-type')).toContain('application/xml');
    expect(await tbx.text()).toContain('<term>Opslaan</term>');

    const bad = await GET(new Request('http://x/api/projects/p1/glossary-file?format=pdf'), ctx);
    expect(bad.status).toBe(400);
  });
});
