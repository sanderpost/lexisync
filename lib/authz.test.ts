import { beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = { membership: { findUnique: vi.fn() } };
const session: any = { isLoggedIn: true, userId: 'u1', organizationId: 'o1' };
const keyOrg = vi.fn();
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({ getSession: async () => session }));
vi.mock('@/lib/auth', () => ({ getOrganizationByKey: (k: string) => keyOrg(k) }));

const a = await import('./authz');

const ORG = (over: Record<string, unknown> = {}): any => ({
  id: 'o1',
  scopes: ['read', 'source:write', 'translation:write', 'publish', 'mcp'],
  legacyKey: false,
  creator: null,
  ...over,
});
const req = (key?: string) => new Request('http://x', { headers: key ? { 'x-api-key': key } : {} });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(session, { isLoggedIn: true, userId: 'u1', organizationId: 'o1' });
  db.membership.findUnique.mockResolvedValue({ role: 'developer', languages: [] });
  keyOrg.mockResolvedValue(null);
});

describe('access', () => {
  it('canAll is false for the language-scoped roles', () => {
    const t = a.accessFor({ role: 'translator', languages: ['nl'] });
    expect(t.can('translate', 'nl')).toBe(true);
    expect(t.canAll('translate')).toBe(false);
    expect(a.accessFor({ role: 'manager' }).canAll('translate')).toBe(true);
    expect(a.accessFor({ role: 'viewer' }).canAll('translate')).toBe(false);
  });

  it('loads a member, maps the legacy and unknown roles, and knows non-members', async () => {
    expect((await a.loadAccess('u1', 'o1'))!.principal.role).toBe('developer');
    db.membership.findUnique.mockResolvedValue({ role: 'member', languages: [] });
    expect((await a.loadAccess('u1', 'o1'))!.principal.role).toBe('manager');
    db.membership.findUnique.mockResolvedValue({ role: 'mystery', languages: [] });
    expect((await a.loadAccess('u1', 'o1'))!.principal.role).toBe('viewer');
    db.membership.findUnique.mockResolvedValue(null);
    expect(await a.loadAccess('u1', 'o1')).toBeNull();
  });

  it('forbidden and languageForbidden are 403', async () => {
    expect(a.forbidden().status).toBe(403);
    expect(await a.forbidden('no').json()).toEqual({ error: 'no' });
    expect(await a.languageForbidden('fr').json()).toEqual({ error: 'Not allowed in language fr' });
    expect(await a.languageForbidden().json()).toEqual({ error: 'Forbidden' });
  });

  it('scopesBeyondRole lists what the creator may not hand out', () => {
    const t = a.accessFor({ role: 'translator', languages: ['nl'] });
    expect(a.scopesBeyondRole(t, ['read', 'translation:write', 'publish', 'source:write'])).toEqual(
      ['publish', 'source:write'],
    );
    expect(a.scopesBeyondRole(a.accessFor({ role: 'developer' }), ['publish', 'mcp'])).toEqual([]);
  });
});

describe('requireSessionAccess', () => {
  it('401 without a session or membership, 403 for a role that may not, else the context', async () => {
    session.isLoggedIn = false;
    expect(((await a.requireSessionAccess('read')) as any).error.status).toBe(401);
    session.isLoggedIn = true;
    session.organizationId = undefined;
    expect(((await a.requireSessionAccess('read')) as any).error.status).toBe(401);
    session.organizationId = 'o1';
    db.membership.findUnique.mockResolvedValue(null);
    expect(((await a.requireSessionAccess('read')) as any).error.status).toBe(401);
    db.membership.findUnique.mockResolvedValue({ role: 'viewer', languages: [] });
    expect(((await a.requireSessionAccess('keys.write')) as any).error.status).toBe(403);
    const ok: any = await a.requireSessionAccess('read');
    expect(ok.organizationId).toBe('o1');
    expect(ok.userId).toBe('u1');
    expect(ok.access.can('read')).toBe(true);
  });
});

describe('API keys act as their creator', () => {
  it('scopeFor: which scope an action needs; the rest is not for keys', () => {
    expect(a.scopeFor('read')).toBe('read');
    expect(a.scopeFor('translate')).toBe('translation:write');
    expect(a.scopeFor('keys.write')).toBe('source:write');
    expect(a.scopeFor('publish')).toBe('publish');
    expect(a.scopeFor('review')).toBe('translation:write');
    expect(a.scopeFor('project.manage')).toBe('source:write');
    expect(a.scopeFor('tasks.manage')).toBe('source:write');
    for (const x of [
      'comment',
      'apikeys.manage',
      'members.manage',
      'org.manage',
      'org.delete',
    ] as const) {
      expect(a.scopeFor(x), x).toBeNull();
    }
  });

  it('keyMayDo: scope and creator must both allow it; the legacy key may do what a key can do', () => {
    expect(a.keyMayDo(ORG(), 'publish')).toBe(true);
    expect(a.keyMayDo(ORG({ scopes: ['read'] }), 'translate')).toBe(false);
    expect(a.keyMayDo(ORG({ scopes: ['translation:write'] }), 'read')).toBe(true);
    expect(a.keyMayDo(ORG({ scopes: [], legacyKey: true }), 'keys.write')).toBe(true);
    expect(a.keyMayDo(ORG(), 'review')).toBe(true);
    expect(a.keyMayDo(ORG(), 'comment')).toBe(false);
    expect(a.keyMayDo(ORG(), 'org.manage')).toBe(false);
    const translator = ORG({ creator: { role: 'translator', languages: ['nl'] } });
    expect(a.keyMayDo(translator, 'translate')).toBe(true);
    expect(a.keyMayDo(translator, 'publish')).toBe(false);
    expect(a.keyMayDo(translator, 'review')).toBe(false);
    expect(a.keyMayDo(translator, 'translate', 'fr')).toBe(false);
    expect(a.accessForKey(translator).can('translate', 'fr')).toBe(false);
    expect(a.accessForKey(translator).can('translate', 'nl')).toBe(true);
    expect(a.accessForKey(ORG()).can('translate', 'fr')).toBe(true);
    expect(a.accessForKey(ORG({ creator: { role: null, languages: [] } })).can('read')).toBe(false);
  });
});

describe('resolveCaller', () => {
  it('uses the key when it is valid, checks scope and creator, never the session', async () => {
    keyOrg.mockResolvedValue(ORG({ creator: { role: 'translator', languages: ['nl'] } }));
    const ok: any = await a.resolveCaller(req('k'), 'translate');
    expect(ok.organizationId).toBe('o1');
    expect(ok.org.id).toBe('o1');
    expect(ok.access.can('translate', 'nl')).toBe(true);
    expect(ok.access.can('translate', 'fr')).toBe(false);
    expect(((await a.resolveCaller(req('k'), 'publish')) as any).error.status).toBe(403);
    expect(keyOrg).toHaveBeenCalledWith('k');
    expect(db.membership.findUnique).not.toHaveBeenCalled();
  });

  it('an unknown key falls back to the session; no session is 401', async () => {
    keyOrg.mockResolvedValue(null);
    const viaSession: any = await a.resolveCaller(req('bad'), 'publish');
    expect(viaSession.org).toBeNull();
    expect(viaSession.access.can('publish')).toBe(true);
    session.isLoggedIn = false;
    expect(((await a.resolveCaller(req(), 'read')) as any).error.status).toBe(401);
    session.isLoggedIn = true;
    session.userId = undefined;
    expect(((await a.resolveCaller(req(), 'read')) as any).error.status).toBe(401);
  });

  it('a member without the right, or no longer a member', async () => {
    db.membership.findUnique.mockResolvedValue({ role: 'viewer', languages: [] });
    expect(((await a.resolveCaller(req(), 'translate')) as any).error.status).toBe(403);
    db.membership.findUnique.mockResolvedValue(null);
    expect(((await a.resolveCaller(req(), 'read')) as any).error.status).toBe(401);
  });
});
