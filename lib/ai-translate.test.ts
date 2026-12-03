import { describe, it, expect, vi, beforeEach } from 'vitest';

const settings = {
  model: 'test-model',
  baseUrl: 'https://llm.test/v1',
  maxKeysPerRequest: 400,
  charBudgetPerRequest: 90_000,
  enabled: true,
};
const getAiApiKey = vi.fn();
vi.mock('@/lib/ai-settings', () => ({
  getAiSettings: async () => settings,
  getAiApiKey: () => getAiApiKey(),
}));

const create = vi.fn();
const ctor = vi.fn();
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: (...a: unknown[]) => create(...a) } };
    constructor(opts: unknown) {
      ctor(opts);
    }
  },
}));

import { aiTranslateBatch, aiTranslateSingle } from './ai-translate';

const items = [{ key: 'hello', source: 'Hello' }];

beforeEach(() => {
  settings.enabled = true;
  getAiApiKey.mockReset();
  create.mockReset();
  ctor.mockReset();
  create.mockResolvedValue({
    model: 'test-model',
    usage: { prompt_tokens: 12, completion_tokens: 3 },
    choices: [{ message: { content: '{"hello":"Hallo"}' } }],
  });
});

describe('aiTranslateBatch', () => {
  it('is blocked when AI translate is disabled platform-wide', async () => {
    settings.enabled = false;
    getAiApiKey.mockResolvedValue('sk-test');
    await expect(aiTranslateBatch({ items, sourceLang: 'en', targetLang: 'nl' })).rejects.toThrow(
      /disabled by platform admin/,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('calls the configured endpoint with the resolved key and returns token usage only', async () => {
    getAiApiKey.mockResolvedValue('sk-byok');
    const res = await aiTranslateBatch({ items, sourceLang: 'en', targetLang: 'nl' });
    expect(ctor).toHaveBeenCalledWith({ apiKey: 'sk-byok', baseURL: 'https://llm.test/v1' });
    expect(res.translations).toEqual({ hello: 'Hallo' });
    expect(res.usage).toEqual({ inputTokens: 12, outputTokens: 3, model: 'test-model' });
  });

  it('fails clearly when no BYOK or env key is available', async () => {
    getAiApiKey.mockResolvedValue(null);
    await expect(aiTranslateBatch({ items, sourceLang: 'en', targetLang: 'nl' })).rejects.toThrow(
      /AI settings \(BYOK\)/,
    );
  });

  it('sends per-key context (description, max length) when present', async () => {
    getAiApiKey.mockResolvedValue('sk-byok');
    await aiTranslateBatch({
      items: [{ key: 'hello', source: 'Hello', context: 'key: hello\nmax length: 5 characters' }],
      sourceLang: 'en',
      targetLang: 'nl',
    });
    const user = create.mock.calls[0][0].messages[1].content as string;
    expect(user).toContain('Context per key');
    expect(user).toContain('max length: 5 characters');
    create.mockClear();
    await aiTranslateBatch({ items, sourceLang: 'en', targetLang: 'nl' });
    expect(create.mock.calls[0][0].messages[1].content).not.toContain('Context per key');
  });
});

describe('aiTranslateSingle (ED-10)', () => {
  it('appends system extras to the system prompt', async () => {
    getAiApiKey.mockResolvedValue('sk-byok');
    await aiTranslateSingle({ userPrompt: 'U', systemExtras: 'GLOSSARY' });
    const [sys, user] = create.mock.calls[0][0].messages;
    expect(sys.content).toMatch(/GLOSSARY$/);
    expect(user.content).toBe('U');
  });
});
