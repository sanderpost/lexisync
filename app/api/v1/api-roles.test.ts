/**
 * P2-02: API keys act as the member who created them. For every role as creator, the v1 routes, the
 * older key routes and /api/catalog follow the role x action matrix and the scope cap.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES, can, principalFrom, scopesAllowedFor, type Action } from '@/lib/permissions';
import { scopeFor } from '@/lib/access';

let current: { role: string; languages: string[] } = { role: 'owner', languages: [] };
let legacy = false;
const db: any = new Proxy(
  {},
  {
    get: (_t, model: string) =>
      new Proxy(
        {},
        {
          get: (_m, fn: string) => async () => {
            if (model === 'membership' && fn === 'findUnique') return { ...current };
            if (model === 'apiCredential' && fn === 'findFirst') {
              if (legacy) return null;
              return {
                id: 'c1',
                scopes: ['read', 'source:write', 'translation:write', 'publish', 'mcp'],
                sourceLanguage: 'en',
                createdById: 'u1',
                organization: { id: 'o1', apiKey: 'h', publicApiKey: null, name: 'A', slug: 'a' },
              };
            }
            if (model === 'organization' && fn.startsWith('find')) {
              return { id: 'o1', name: 'A', slug: 'a' };
            }
            if (model === 'project' && fn.startsWith('find')) {
              return { id: 'p1', organizationId: 'o1', referenceLng: 'en', sourceLanguage: 'en' };
            }
            if (model === 'key' && fn === 'findFirst') return { id: 'k1' };
            if (model === 'namespace' && fn !== 'findMany') return { id: 'ns1', name: 'c' };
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
  getSession: async () => ({ isLoggedIn: false, save: async () => {} }),
}));

type Need = [Action, string?];
type Case = {
  name: string;
  route: () => Promise<any>;
  method: string;
  body?: unknown;
  needs: Need[];
  /** Touches every language. */
  everyLanguage?: Action;
};
const V = (_m: string, ...needs: Need[]) => needs;
const CASES: Case[] = [
  {
    name: 'create project',
    route: () => import('@/app/api/v1/projects/route'),
    method: 'POST',
    body: { name: 'N' },
    needs: V('POST', ['project.manage']),
  },
  {
    name: 'rename project',
    route: () => import('@/app/api/v1/projects/[projectId]/route'),
    method: 'PATCH',
    body: { name: 'N' },
    needs: [['project.manage']],
  },
  {
    name: 'delete project',
    route: () => import('@/app/api/v1/projects/[projectId]/route'),
    method: 'DELETE',
    needs: [['project.manage']],
  },
  {
    name: 'add language',
    route: () => import('@/app/api/v1/projects/[projectId]/languages/route'),
    method: 'POST',
    body: { code: 'fr' },
    needs: [['project.manage']],
  },
  {
    name: 'remove language',
    route: () => import('@/app/api/v1/projects/[projectId]/languages/[code]/route'),
    method: 'DELETE',
    needs: [['project.manage']],
  },
  {
    name: 'webhooks list',
    route: () => import('@/app/api/v1/projects/[projectId]/webhooks/route'),
    method: 'GET',
    needs: [['project.manage']],
  },
  {
    name: 'webhook create',
    route: () => import('@/app/api/v1/projects/[projectId]/webhooks/route'),
    method: 'POST',
    body: { url: 'https://x.nl' },
    needs: [['project.manage']],
  },
  {
    name: 'publish version',
    route: () => import('@/app/api/v1/projects/[projectId]/versions/route'),
    method: 'POST',
    body: { version: 'v1' },
    needs: [['publish']],
  },
  {
    name: 'issue status',
    route: () => import('@/app/api/v1/projects/[projectId]/issues/route'),
    method: 'PATCH',
    body: { id: 'i', status: 'open' },
    needs: [['review']],
  },
  {
    name: 'review in nl',
    route: () => import('@/app/api/v1/projects/[projectId]/review/route'),
    method: 'POST',
    body: { action: 'approve', keyId: 'k1', languageCode: 'nl' },
    needs: [['review', 'nl']],
  },
  {
    name: 'review in fr',
    route: () => import('@/app/api/v1/projects/[projectId]/review/route'),
    method: 'POST',
    body: { action: 'approve', keyId: 'k1', languageCode: 'fr' },
    needs: [['review', 'fr']],
  },
  {
    name: 'bulk approve in nl',
    route: () => import('@/app/api/v1/projects/[projectId]/bulk/route'),
    method: 'POST',
    body: { action: 'approve', filter: { languageCode: 'nl' } },
    needs: [['review', 'nl']],
  },
  {
    name: 'bulk delete everywhere',
    route: () => import('@/app/api/v1/projects/[projectId]/bulk/route'),
    method: 'POST',
    body: { action: 'delete', filter: {} },
    needs: [],
    everyLanguage: 'translate',
  },
  {
    name: 'translate job',
    route: () => import('@/app/api/v1/projects/[projectId]/jobs/translate/route'),
    method: 'POST',
    body: {},
    needs: [],
    everyLanguage: 'translate',
  },
  {
    name: 'write translations nl',
    route: () => import('@/app/api/v1/projects/[projectId]/translations/route'),
    method: 'PUT',
    body: { languageCode: 'nl', entries: { a: 'x' } },
    needs: [['translate', 'nl'], ['keys.write']],
  },
  {
    name: 'write translations fr',
    route: () => import('@/app/api/v1/projects/[projectId]/translations/route'),
    method: 'PUT',
    body: { languageCode: 'fr', entries: { a: 'x' } },
    needs: [['translate', 'fr'], ['keys.write']],
  },
  {
    name: 'write source text',
    route: () => import('@/app/api/v1/projects/[projectId]/translations/route'),
    method: 'PUT',
    body: { languageCode: 'en', entries: { a: 'x' } },
    needs: [['keys.write']],
  },
  {
    name: 'add keys with values',
    route: () => import('@/app/api/v1/projects/[projectId]/keys/route'),
    method: 'POST',
    body: { keys: [{ identifier: 'a', value: 'x', languageCode: 'nl' }] },
    needs: [['translate', 'nl'], ['keys.write']],
  },
  {
    name: 'delete keys',
    route: () => import('@/app/api/v1/projects/[projectId]/keys/route'),
    method: 'DELETE',
    body: { keys: ['a'] },
    needs: [['keys.write']],
  },
  {
    name: 'old translations route nl (existing key)',
    route: () => import('@/app/api/translations/route'),
    method: 'POST',
    body: { projectId: 'p1', namespace: 'c', identifier: 'a', languageCode: 'nl', value: 'x' },
    needs: [['translate', 'nl']],
  },
  {
    name: 'sync nl',
    route: () => import('@/app/api/sync/route'),
    method: 'POST',
    body: { projectId: 'p1', languageCode: 'nl', data: { a: 'x' } },
    needs: [['translate', 'nl'], ['keys.write']],
  },
  {
    name: 'catalog save nl',
    route: () => import('@/app/api/catalog/route'),
    method: 'PATCH',
    body: { projectId: 'p1', namespace: 'c', identifier: 'a', languageCode: 'nl', value: 'x' },
    needs: [['translate', 'nl']],
  },
  {
    name: 'catalog save fr',
    route: () => import('@/app/api/catalog/route'),
    method: 'PATCH',
    body: { projectId: 'p1', namespace: 'c', identifier: 'a', languageCode: 'fr', value: 'x' },
    needs: [['translate', 'fr']],
  },
  {
    name: 'old publish',
    route: () => import('@/app/api/publish/route'),
    method: 'POST',
    body: { projectId: 'p1' },
    needs: [['publish']],
  },
  {
    name: 'list my tasks',
    route: () => import('@/app/api/v1/tasks/route'),
    method: 'GET',
    needs: [['read']],
  },
  {
    name: 'list project tasks',
    route: () => import('@/app/api/v1/projects/[projectId]/tasks/route'),
    method: 'GET',
    needs: [['read']],
  },
  {
    name: 'create task',
    route: () => import('@/app/api/v1/projects/[projectId]/tasks/route'),
    method: 'POST',
    body: {
      type: 'translate',
      languageCode: 'nl',
      assigneeId: 'u2',
      deadline: '2026-12-31T00:00:00.000Z',
      keyIds: ['k1'],
    },
    needs: [['tasks.manage']],
  },
  {
    name: 'close task',
    route: () => import('@/app/api/v1/projects/[projectId]/tasks/[taskId]/close/route'),
    method: 'POST',
    needs: [['tasks.manage']],
  },
  {
    name: 'tmx export',
    route: () => import('@/app/api/v1/projects/[projectId]/tmx/route'),
    method: 'GET',
    needs: [['read']],
  },
  {
    name: 'tmx preview',
    route: () => import('@/app/api/v1/projects/[projectId]/tmx/route'),
    method: 'POST',
    body: { content: '<tmx/>', mode: 'preview' },
    needs: [['read']],
  },
  {
    name: 'tmx import',
    route: () => import('@/app/api/v1/projects/[projectId]/tmx/route'),
    method: 'POST',
    body: { content: '<tmx/>', mode: 'import', conflict: 'skip' },
    needs: [['project.manage']],
  },
  {
    name: 'glossary file export',
    route: () => import('@/app/api/v1/projects/[projectId]/glossary-file/route'),
    method: 'GET',
    needs: [['read']],
  },
  {
    name: 'glossary file preview',
    route: () => import('@/app/api/v1/projects/[projectId]/glossary-file/route'),
    method: 'POST',
    body: { content: 'sourceTerm,targetTerm', mode: 'preview' },
    needs: [['read']],
  },
  {
    name: 'glossary file import',
    route: () => import('@/app/api/v1/projects/[projectId]/glossary-file/route'),
    method: 'POST',
    body: { content: 'sourceTerm,targetTerm', mode: 'import', conflict: 'skip' },
    needs: [['project.manage']],
  },
];

const params = { params: Promise.resolve({ projectId: 'p1', code: 'fr', jobId: 'j1', ns: 'c' }) };
async function outcome(c: Case): Promise<number | 'passed'> {
  const mod = await c.route();
  const req = new Request('http://x/api', {
    method: c.method,
    headers: { 'x-api-key': 'sk_test', 'content-type': 'application/json' },
    ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}),
  });
  try {
    const res = await mod[c.method](req, params);
    return res.status === 403 || res.status === 401 ? res.status : 'passed';
  } catch {
    return 'passed';
  }
}

describe('API key x role matrix (P2-02)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  for (const role of ROLES) {
    it(role + ': a key made by this member does what the role allows, and no more', async () => {
      const languages = role === 'translator' || role === 'reviewer' ? ['nl'] : [];
      current = { role, languages };
      const p = principalFrom(role, languages);
      const scopes = scopesAllowedFor(p);
      const wrong: string[] = [];
      for (const c of CASES) {
        const fits = (action: Action, lang?: string) => {
          const scope = scopeFor(action);
          return can(p, action, lang) && (!scope || scopes.includes(scope));
        };
        const allowed =
          c.needs.every(([a, l]) => fits(a, l)) &&
          (!c.everyLanguage ||
            (fits(c.everyLanguage) && role !== 'translator' && role !== 'reviewer'));
        const got = await outcome(c);
        if (got === 401 || (allowed ? got !== 'passed' : got !== 403)) {
          wrong.push(c.name + ': should be ' + (allowed ? 'allowed' : '403') + ', got ' + got);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  it('the organization legacy key keeps full access', async () => {
    // no credential row: falls back to the organization's own key
    legacy = true;
    try {
      current = { role: 'viewer', languages: [] };
      for (const c of CASES) expect(await outcome(c), c.name).toBe('passed');
    } finally {
      legacy = false;
    }
  });
});
