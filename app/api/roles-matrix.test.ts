/**
 * P2-02: every guarded route does what the role x action matrix says. A route that lets a role
 * through is anything but 403; a route that refuses it answers 403 (and does nothing else).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIONS, ROLES, can, principalFrom, type Action } from '@/lib/permissions';

let current: { role: string; languages: string[] } = { role: 'owner', languages: [] };
const db: any = new Proxy(
  {},
  {
    get: (_t, model: string) =>
      new Proxy(
        {},
        {
          get: (_m, fn: string) => async () => {
            if (model === 'membership' && fn === 'findUnique') return { ...current };
            if (model === 'project' && fn.startsWith('find')) {
              return { id: 'p1', organizationId: 'o1', referenceLng: 'en', sourceLanguage: 'en' };
            }
            if (model === 'key' && fn.startsWith('find')) return { id: 'k1' };
            if (fn === 'findMany') return [];
            if (fn === 'count') return 0;
            return null;
          },
        },
      ),
  },
);
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({
    isLoggedIn: true,
    userId: 'u1',
    email: 'u@x.nl',
    organizationId: 'o1',
    save: async () => {},
  }),
}));

type Case = {
  name: string;
  route: () => Promise<any>;
  method: string;
  url?: string;
  body?: unknown;
  action: Action;
  language?: string;
  /** Translators and reviewers may not: the call touches every language. */
  allLanguages?: boolean;
  dynamic?: boolean;
};
const P = { params: Promise.resolve({ projectId: 'p1' }) };
const CASES: Case[] = [
  {
    name: 'org rename',
    route: () => import('@/app/api/org/route'),
    method: 'PATCH',
    body: { name: 'N' },
    action: 'org.manage',
  },
  {
    name: 'create project',
    route: () => import('@/app/api/org/route'),
    method: 'POST',
    body: { name: 'N' },
    action: 'project.manage',
  },
  {
    name: 'delete org',
    route: () => import('@/app/api/org/delete/route'),
    method: 'POST',
    body: {},
    action: 'org.delete',
  },
  {
    name: 'delete project',
    route: () => import('@/app/api/projects/[projectId]/route'),
    method: 'DELETE',
    action: 'project.manage',
    dynamic: true,
  },
  {
    name: 'add language',
    route: () => import('@/app/api/projects/[projectId]/languages/route'),
    method: 'POST',
    body: { code: 'fr' },
    action: 'project.manage',
    dynamic: true,
  },
  {
    name: 'remove language',
    route: () => import('@/app/api/projects/[projectId]/languages/route'),
    method: 'DELETE',
    body: { code: 'fr' },
    action: 'project.manage',
    dynamic: true,
  },
  {
    name: 'list org keys',
    route: () => import('@/app/api/org/keys/route'),
    method: 'GET',
    action: 'read',
  },
  {
    name: 'rotate org keys',
    route: () => import('@/app/api/org/keys/route'),
    method: 'POST',
    body: { action: 'rotate', which: 'public' },
    action: 'org.manage',
  },
  {
    name: 'revoke org key',
    route: () => import('@/app/api/org/keys/route'),
    method: 'DELETE',
    url: 'http://x/api/org/keys?id=c1',
    action: 'apikeys.manage',
  },
  {
    name: 'list project keys',
    route: () => import('@/app/api/projects/[projectId]/keys/route'),
    method: 'GET',
    action: 'apikeys.manage',
    dynamic: true,
  },
  {
    name: 'quality: save config',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'config_save', qualityConfig: {} },
    action: 'project.manage',
  },
  {
    name: 'quality: create webhook',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'webhook_create', url: 'https://x.nl' },
    action: 'project.manage',
  },
  {
    name: 'quality: list webhooks',
    route: () => import('@/app/api/quality/route'),
    method: 'GET',
    url: 'http://x/api/quality?projectId=p1&op=webhooks',
    action: 'project.manage',
  },
  {
    name: 'quality: status',
    route: () => import('@/app/api/quality/route'),
    method: 'GET',
    url: 'http://x/api/quality?projectId=p1&op=status',
    action: 'read',
  },
  {
    name: 'quality: issue status',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'issue_status', id: 'i1', status: 'resolved' },
    action: 'review',
  },
  {
    name: 'quality: review nl',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'review', action: 'approve', keyId: 'k1', languageCode: 'nl' },
    action: 'review',
    language: 'nl',
  },
  {
    name: 'quality: review fr',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'review', action: 'approve', keyId: 'k1', languageCode: 'fr' },
    action: 'review',
    language: 'fr',
  },
  {
    name: 'quality: bulk approve in nl',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'bulk', action: 'approve', filter: { languageCode: 'nl' } },
    action: 'review',
    language: 'nl',
  },
  {
    name: 'quality: bulk delete everywhere',
    route: () => import('@/app/api/quality/route'),
    method: 'POST',
    body: { projectId: 'p1', op: 'bulk', action: 'delete', filter: {} },
    action: 'translate',
    allLanguages: true,
  },
  {
    name: 'intelligence: set policy',
    route: () => import('@/app/api/intelligence/route'),
    method: 'POST',
    body: { projectId: 'p1', action: 'set_policy', policy: {} },
    action: 'project.manage',
  },
  {
    name: 'intelligence: glossary',
    route: () => import('@/app/api/intelligence/route'),
    method: 'POST',
    body: { projectId: 'p1', action: 'delete_glossary_term', termId: 't' },
    action: 'project.manage',
  },
  {
    name: 'intelligence: start job',
    route: () => import('@/app/api/intelligence/route'),
    method: 'POST',
    body: { projectId: 'p1', action: 'start_job' },
    action: 'translate',
    allLanguages: true,
  },
  {
    name: 'intelligence: list jobs',
    route: () => import('@/app/api/intelligence/route'),
    method: 'GET',
    url: 'http://x/api/intelligence?projectId=p1&action=list_jobs',
    action: 'read',
  },
  {
    name: 'bulk approve',
    route: () => import('@/app/api/projects/[projectId]/bulk/route'),
    method: 'POST',
    body: { action: 'approve', pairs: [{ keyId: 'k1', lang: 'nl' }] },
    action: 'review',
    dynamic: true,
  },
  {
    name: 'bulk tag',
    route: () => import('@/app/api/projects/[projectId]/bulk/route'),
    method: 'POST',
    body: { action: 'tag', tag: 'ui', pairs: [{ keyId: 'k1', lang: 'nl' }] },
    action: 'keys.write',
    dynamic: true,
  },
  {
    name: 'bulk clear',
    route: () => import('@/app/api/projects/[projectId]/bulk/route'),
    method: 'POST',
    body: { action: 'clear', pairs: [{ keyId: 'k1', lang: 'nl' }] },
    action: 'translate',
    dynamic: true,
  },
  {
    name: 'propagate nl',
    route: () => import('@/app/api/projects/[projectId]/propagate/route'),
    method: 'POST',
    body: { fromKeyId: 'k1', lng: 'nl', keyIds: ['k2'] },
    action: 'translate',
    language: 'nl',
    dynamic: true,
  },
  {
    name: 'propagate fr',
    route: () => import('@/app/api/projects/[projectId]/propagate/route'),
    method: 'POST',
    body: { fromKeyId: 'k1', lng: 'fr', keyIds: ['k2'] },
    action: 'translate',
    language: 'fr',
    dynamic: true,
  },
  {
    name: 'ai suggestion fr',
    route: () => import('@/app/api/projects/[projectId]/assist/ai/route'),
    method: 'POST',
    body: { keyId: 'k1', lng: 'fr' },
    action: 'translate',
    language: 'fr',
    dynamic: true,
  },
  {
    name: 'comment',
    route: () => import('@/app/api/projects/[projectId]/comments/route'),
    method: 'POST',
    body: { keyId: 'k1', body: 'hi' },
    action: 'comment',
    dynamic: true,
  },
  {
    name: 'screenshot link',
    route: () => import('@/app/api/projects/[projectId]/screenshots/route'),
    method: 'PATCH',
    body: { screenshotId: 's1', keyId: 'k1' },
    action: 'keys.write',
    dynamic: true,
  },
  {
    name: 'save translation nl',
    route: () => import('@/app/api/catalog/route'),
    method: 'PATCH',
    body: { projectId: 'p1', namespace: 'common', identifier: 'a', languageCode: 'nl', value: 'x' },
    action: 'translate',
    language: 'nl',
  },
  {
    name: 'save translation fr',
    route: () => import('@/app/api/catalog/route'),
    method: 'PATCH',
    body: { projectId: 'p1', namespace: 'common', identifier: 'a', languageCode: 'fr', value: 'x' },
    action: 'translate',
    language: 'fr',
  },
  {
    name: 'add key',
    route: () => import('@/app/api/catalog/route'),
    method: 'POST',
    body: { projectId: 'p1', identifier: 'new.key' },
    action: 'keys.write',
  },
  {
    name: 'add language (catalog)',
    route: () => import('@/app/api/catalog/route'),
    method: 'POST',
    body: { projectId: 'p1', code: 'de' },
    action: 'project.manage',
  },
  {
    name: 'key metadata',
    route: () => import('@/app/api/catalog/key/route'),
    method: 'PATCH',
    body: { projectId: 'p1', keyId: 'k1', description: 'd' },
    action: 'keys.write',
  },
  {
    name: 'catalog list',
    route: () => import('@/app/api/catalog/route'),
    method: 'GET',
    url: 'http://x/api/catalog?projectId=p1&language=nl',
    action: 'read',
  },
  {
    name: 'restore revision',
    route: () => import('@/app/api/history/route'),
    method: 'POST',
    body: { action: 'restore', revisionId: 'r1' },
    action: 'translate',
  },
  {
    name: 'publish',
    route: () => import('@/app/api/publish/route'),
    method: 'POST',
    body: { projectId: 'p1' },
    action: 'publish',
  },
  {
    name: 'publish history',
    route: () => import('@/app/api/publish/route'),
    method: 'GET',
    url: 'http://x/api/publish?projectId=p1&audit=1',
    action: 'read',
  },
  {
    name: 'list my tasks',
    route: () => import('@/app/api/tasks/route'),
    method: 'GET',
    action: 'read',
  },
  {
    name: 'list project tasks',
    route: () => import('@/app/api/projects/[projectId]/tasks/route'),
    method: 'GET',
    action: 'read',
    dynamic: true,
  },
  {
    name: 'create task',
    route: () => import('@/app/api/projects/[projectId]/tasks/route'),
    method: 'POST',
    body: {
      type: 'translate',
      languageCode: 'nl',
      assigneeId: 'u2',
      deadline: '2026-12-31T00:00:00.000Z',
      keyIds: ['k1'],
    },
    action: 'tasks.manage',
    dynamic: true,
  },
  {
    name: 'close task',
    route: () => import('@/app/api/projects/[projectId]/tasks/[taskId]/close/route'),
    method: 'POST',
    action: 'tasks.manage',
    dynamic: true,
  },
  {
    name: 'tmx export',
    route: () => import('@/app/api/projects/[projectId]/tmx/route'),
    method: 'GET',
    action: 'read',
    dynamic: true,
  },
  {
    name: 'tmx preview',
    route: () => import('@/app/api/projects/[projectId]/tmx/route'),
    method: 'POST',
    body: { content: '<tmx/>', mode: 'preview' },
    action: 'read',
    dynamic: true,
  },
  {
    name: 'tmx import',
    route: () => import('@/app/api/projects/[projectId]/tmx/route'),
    method: 'POST',
    body: { content: '<tmx/>', mode: 'import', conflict: 'skip' },
    action: 'project.manage',
    dynamic: true,
  },
  {
    name: 'glossary file export',
    route: () => import('@/app/api/projects/[projectId]/glossary-file/route'),
    method: 'GET',
    action: 'read',
    dynamic: true,
  },
  {
    name: 'glossary file preview',
    route: () => import('@/app/api/projects/[projectId]/glossary-file/route'),
    method: 'POST',
    body: { content: 'sourceTerm,targetTerm', mode: 'preview' },
    action: 'read',
    dynamic: true,
  },
  {
    name: 'glossary file import',
    route: () => import('@/app/api/projects/[projectId]/glossary-file/route'),
    method: 'POST',
    body: { content: 'sourceTerm,targetTerm', mode: 'import', conflict: 'skip' },
    action: 'project.manage',
    dynamic: true,
  },
];

async function status(c: Case): Promise<number | 'passed'> {
  const mod = await c.route();
  const fn = mod[c.method];
  const req = new Request(c.url ?? 'http://x/api', {
    method: c.method,
    ...(c.body !== undefined
      ? { body: JSON.stringify(c.body), headers: { 'content-type': 'application/json' } }
      : {}),
  });
  try {
    const res = await fn(req, c.dynamic ? P : undefined);
    return res.status === 403 || res.status === 401 ? res.status : 'passed';
  } catch {
    return 'passed'; // got past the gate and failed on the empty test database
  }
}

describe('role x route matrix (P2-02)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    current = { role: 'owner', languages: [] };
  });

  for (const role of ROLES) {
    it(role + ': each route follows the matrix', async () => {
      const languages = role === 'translator' || role === 'reviewer' ? ['nl'] : [];
      current = { role, languages };
      const p = principalFrom(role, languages);
      const wrong: string[] = [];
      for (const c of CASES) {
        const allowed = c.allLanguages
          ? can(p, c.action) && role !== 'translator' && role !== 'reviewer'
          : can(p, c.action, c.language);
        const got = await status(c);
        if (got === 401 || (allowed ? got !== 'passed' : got !== 403)) {
          wrong.push(
            c.name +
              ' (' +
              c.action +
              ') should be ' +
              (allowed ? 'allowed' : '403') +
              ', got ' +
              got,
          );
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  it('a role this version does not know can read and nothing else', async () => {
    current = { role: 'mystery', languages: [] };
    const wrong: string[] = [];
    for (const c of CASES) {
      const allowed = c.action === 'read';
      const got = await status(c);
      if (allowed ? got !== 'passed' : got !== 403) wrong.push(c.name + ' got ' + got);
    }
    expect(wrong).toEqual([]);
  });

  it('every action of the matrix is exercised by at least one route', () => {
    const covered = new Set(CASES.map((c) => c.action));
    // 'members.manage' has its own tests (members.test.ts); comments are covered above.
    for (const a of ACTIONS.filter((x) => x !== 'members.manage'))
      expect(covered.has(a), a).toBe(true);
    expect(ROLES.length).toBe(7);
  });
});
