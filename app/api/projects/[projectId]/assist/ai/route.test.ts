import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestionLabel } from '@/lib/editor-v2/i18n/format';
import { makeT } from '@/lib/editor-v2/test/i18n';

const db: any = {
  project: { findUniqueOrThrow: vi.fn() },
  key: { findFirst: vi.fn() },
};
const auth = vi.fn();
const settings = { enabled: true, charBudgetPerRequest: 90_000 };
const { single, glossary, mtTranslate } = vi.hoisted(() => ({
  single: vi.fn(),
  glossary: vi.fn(),
  mtTranslate: vi.fn(),
}));
const ALLOW = { principal: { role: 'owner' }, can: () => true, canAll: () => true };
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/dashboard-auth', () => ({
  requireSessionProject: (id: string, action: string) => auth(id, action),
}));
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => settings }));
vi.mock('@/lib/ai-translate', () => ({ aiTranslateSingle: (o: unknown) => single(o) }));
vi.mock('@/lib/i18n-intelligence/jobs', () => ({
  loadGlossary: (...a: unknown[]) => glossary(...a),
}));
vi.mock('@/lib/i18n-intelligence/providers/registry', () => ({
  getProvider: (id: string) => ({
    id,
    translate: (req: unknown) => mtTranslate(id, req),
    isTransientError: () => false,
  }),
}));

const { POST } = await import('./route');
const { ASSIST_AI_LIMIT } = await import('@/lib/editor-v2/limits');
const { __resetRateLimitForTests } = await import('@/lib/rate-limit');

const call = (body: unknown) =>
  POST(
    new Request('http://x/api/projects/p1/assist/ai', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ projectId: 'p1' }) },
  );

const KEY = {
  id: 'k1',
  identifier: 'files_other',
  description: 'Header counter',
  maxLength: 40,
  namespaceId: 'ns',
  namespace: { name: 'app' },
  translations: [{ value: 'You have {{count}} files' }],
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetRateLimitForTests();
  settings.enabled = true;
  settings.charBudgetPerRequest = 90_000;
  auth.mockResolvedValue({
    access: ALLOW,
    organizationId: 'o1',
    project: { id: 'p1', styleGuide: { tone: 'informal' } },
    session: { email: 'a@b' },
    actor: { userId: 'u1' },
  });
  db.project.findUniqueOrThrow.mockResolvedValue({ referenceLng: 'en' });
  db.key.findFirst.mockImplementation(async (q: any) => {
    if (q.where.id) return KEY;
    if (q.where.identifier.lt)
      return { identifier: 'files_one', translations: [{ value: 'One file' }] };
    return { identifier: 'title', translations: [] };
  });
  glossary.mockResolvedValue([
    {
      id: 'g',
      sourceTerm: 'file',
      targetTerm: 'bestand',
      kind: 'required',
      caseSensitive: false,
      languageCode: null,
      enabled: true,
    },
  ]);
  mtTranslate.mockReset();
  single.mockResolvedValue({
    content: '{"translation":"Je hebt {{count}} bestanden"}',
    usage: { model: 'gpt-x', inputTokens: 1, outputTokens: 1 },
  });
});

describe('POST /api/projects/:id/assist/ai (ED-10)', () => {
  it('builds the prompt with full context and returns a validated suggestion; writes nothing', async () => {
    const res = await call({ keyId: 'k1', lng: 'nl' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.suggestion).toMatchObject({
      kind: 'ai',
      text: 'Je hebt {{count}} bestanden',
      pick: { kind: 'ai', model: 'gpt-x' },
    });
    const { userPrompt, systemExtras } = single.mock.calls[0][0];
    expect(userPrompt).toContain('Description (context from the developer): Header counter');
    expect(userPrompt).toContain('Maximum length: 40 characters');
    expect(userPrompt).toContain('Plural category: other');
    expect(userPrompt).toContain('Placeholders that must appear unchanged: {{count}}');
    expect(userPrompt).toContain('- files_one: "One file"');
    expect(userPrompt).not.toContain('title');
    expect(userPrompt).toContain('Namespace: app');
    expect(systemExtras).toContain('bestand');
    expect(glossary).toHaveBeenCalledWith('p1', 'nl');
    expect(Object.keys(db)).toEqual(['project', 'key']);
  });

  it('a dropped placeholder is returned with the error', async () => {
    single.mockResolvedValueOnce({ content: '{"translation":"Bestanden"}', usage: { model: 'm' } });
    const body = await (await call({ keyId: 'k1', lng: 'nl' })).json();
    expect(suggestionLabel(makeT('nl'), body.suggestion)).toBe('OpenAI (met fout)');
    expect(suggestionLabel(makeT('en'), body.suggestion)).toBe('OpenAI (with error)');
    expect(body.suggestion.findings[0].severity).toBe('error');
  });

  it('platform toggle off → 403 before anything else', async () => {
    settings.enabled = false;
    const res = await call({ keyId: 'k1', lng: 'nl' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'ai_disabled_by_platform_admin' });
    expect(single).not.toHaveBeenCalled();
  });

  it('rate-limited per user', async () => {
    for (let i = 0; i < ASSIST_AI_LIMIT; i++) {
      expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(200);
    }
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(429);
    auth.mockResolvedValue({
      access: ALLOW,
      organizationId: 'o1',
      project: { id: 'p1', styleGuide: null },
      session: { email: 'other@b' },
      actor: { userId: null },
    });
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(200);
  });

  it('validation, auth, limits and failures', async () => {
    auth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(401);
    expect((await call('not json')).status).toBe(400);
    expect((await call({ keyId: 'k1', lng: 3 })).status).toBe(400);
    expect((await call({ keyId: 'k1', lng: 'en' })).status).toBe(400);
    db.key.findFirst.mockResolvedValueOnce(null);
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(404);
    db.key.findFirst.mockResolvedValueOnce({ ...KEY, translations: [] });
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(400);
    db.project.findUniqueOrThrow.mockResolvedValueOnce({ referenceLng: null });
    expect((await call({ keyId: 'k1', lng: 'en' })).status).toBe(400);
    settings.charBudgetPerRequest = 10;
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(413);
    settings.charBudgetPerRequest = 90_000;
    glossary.mockResolvedValueOnce([]);
    auth.mockResolvedValueOnce({
      access: ALLOW,
      organizationId: 'o1',
      project: { id: 'p1', styleGuide: null },
      session: {},
      actor: { userId: 'u1' },
    });
    single.mockResolvedValueOnce({ content: 'sorry', usage: { model: 'm' } });
    expect((await call({ keyId: 'k1', lng: 'nl' })).status).toBe(502);
    expect(single.mock.calls.at(-1)![0].systemExtras).toBeUndefined();
    single.mockRejectedValueOnce(new Error('No OpenAI-compatible API key configured'));
    const res = await call({ keyId: 'k1', lng: 'nl' });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'ai_failed' });
  });

  it('returns one suggestion per provider in the project order, labelled by name', async () => {
    const secret = 'super-secret-key-zzzz';
    db.project.findUniqueOrThrow.mockResolvedValueOnce({
      referenceLng: 'en',
      autoTranslateConfig: { providerOrder: ['deepl', 'google', 'ai-gateway'] },
    });
    mtTranslate.mockImplementation(async (id: string) => {
      if (id === 'google') throw new Error(`X-Goog-Api-Key: ${secret}`);
      return {
        provider: 'deepl',
        model: 'deepl',
        items: [{ id: 'k1', text: 'Je hebt {{count}} bestanden', confidence: 'medium' }],
      };
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call({ keyId: 'k1', lng: 'nl' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.suggestions.map((s: { pick: { provider?: string } }) => s.pick.provider)).toEqual([
      'deepl',
      'ai-gateway',
    ]);
    expect(suggestionLabel(makeT('nl'), body.suggestions[0])).toBe('DeepL');
    expect(suggestionLabel(makeT('nl'), body.suggestions[1])).toBe('OpenAI');
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(log).not.toHaveBeenCalled();
    expect(mtTranslate.mock.calls[0][1].glossaryTerms[0].targetTerm).toBe('bestand');
    log.mockRestore();
  });
});
