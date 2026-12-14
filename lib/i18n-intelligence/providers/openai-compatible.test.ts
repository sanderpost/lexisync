import { describe, it, expect, vi, beforeEach } from 'vitest';

const settings = {
  model: 'test-model',
  baseUrl: 'https://llm.test/v1',
  maxKeysPerRequest: 400,
  charBudgetPerRequest: 90_000,
  enabled: true,
};
vi.mock('@/lib/ai-settings', () => ({ getAiSettings: async () => settings }));

const aiTranslateBatch = vi.fn();
vi.mock('@/lib/ai-translate', async (orig) => {
  const real = await orig<typeof import('@/lib/ai-translate')>();
  return { ...real, aiTranslateBatch: (o: unknown) => aiTranslateBatch(o) };
});

import { OpenAiCompatibleProvider as AiGatewayProvider } from './openai-compatible';

const req = (n: number, source = 'Hello') => ({
  items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, source: `${source} ${i}` })),
  sourceLang: 'en',
  targetLang: 'nl',
});

beforeEach(() => {
  Object.assign(settings, { enabled: true, maxKeysPerRequest: 400, charBudgetPerRequest: 90_000 });
  aiTranslateBatch.mockReset();
  aiTranslateBatch.mockImplementation(async (o: { items: { key: string; source: string }[] }) => ({
    translations: Object.fromEntries(o.items.map((it) => [it.key, `nl:${it.source}`])),
    usage: { inputTokens: 10, outputTokens: 5, model: 'test-model' },
  }));
});

describe('AiGatewayProvider', () => {
  it('is blocked when the platform toggle is off', async () => {
    settings.enabled = false;
    await expect(AiGatewayProvider.translate(req(3))).rejects.toThrow(/disabled/);
    expect(aiTranslateBatch).not.toHaveBeenCalled();
  });

  it('enforces max keys per request', async () => {
    settings.maxKeysPerRequest = 2;
    const res = await AiGatewayProvider.translate(req(5));
    expect(aiTranslateBatch).toHaveBeenCalledTimes(3);
    for (const [call] of aiTranslateBatch.mock.calls) {
      expect((call as { items: unknown[] }).items.length).toBeLessThanOrEqual(2);
    }
    expect(res.items).toHaveLength(5);
  });

  it('enforces the per-request character limit', async () => {
    settings.charBudgetPerRequest = 1000;
    const long = 'x'.repeat(400);
    await AiGatewayProvider.translate(req(6, long));
    expect(aiTranslateBatch.mock.calls.length).toBeGreaterThan(1);
    for (const [call] of aiTranslateBatch.mock.calls) {
      const body = JSON.stringify(
        Object.fromEntries(
          (call as { items: { key: string; source: string }[] }).items.map((it) => [
            it.key,
            it.source,
          ]),
        ),
      );
      expect(body.length).toBeLessThanOrEqual(1000);
    }
  });

  it('reports token usage only (no cost)', async () => {
    const res = await AiGatewayProvider.translate(req(1));
    expect(res.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
  });
});
