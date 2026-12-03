import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const findUnique = vi.fn();
vi.mock('@/lib/prisma', () => ({
  default: { platformSetting: { findUnique: (...a: unknown[]) => findUnique(...a) } },
}));
vi.mock('@/lib/secrets-crypto', () => ({
  decryptSecret: (enc: string) => `decrypted:${enc}`,
  maskSecret: () => 'sk-…masked',
}));

import {
  AI_SECRETS_SETTING_KEY,
  AI_SETTINGS_KEY,
  DEFAULT_AI_SETTINGS,
  __resetAiSettingsCache,
  getAiApiKey,
  getAiSettings,
  parseAiSettings,
} from './ai-settings';

const ENV_KEYS = ['OPENAI_API_KEY', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'] as const;
const bak: Record<string, string | undefined> = {};

beforeEach(() => {
  findUnique.mockReset();
  __resetAiSettingsCache();
  for (const k of ENV_KEYS) {
    bak[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (bak[k] === undefined) delete process.env[k];
    else process.env[k] = bak[k];
  }
});

describe('parseAiSettings', () => {
  it('returns defaults for null', () => {
    const p = parseAiSettings(null);
    expect(p.model).toBe(DEFAULT_AI_SETTINGS.model);
    expect(p.baseUrl).toContain('http');
    expect(p.enabled).toBe(true);
  });

  it('merges partial overrides and trims the base URL', () => {
    const p = parseAiSettings({ model: 'openai/gpt-5-nano', baseUrl: 'https://x.test/v1/' });
    expect(p.model).toBe('openai/gpt-5-nano');
    expect(p.baseUrl).toBe('https://x.test/v1');
    expect(p.maxKeysPerRequest).toBe(DEFAULT_AI_SETTINGS.maxKeysPerRequest);
  });

  it('clamps per-request limits', () => {
    const p = parseAiSettings({ maxKeysPerRequest: 0, charBudgetPerRequest: 10 });
    expect(p.maxKeysPerRequest).toBe(1);
    expect(p.charBudgetPerRequest).toBe(1000);
  });

  it('drops legacy token-rate fields from stored 1.0.0 JSON', () => {
    const p = parseAiSettings({
      model: 'gpt-4.1-nano',
      inputUsdPerMTok: 0.1,
      outputUsdPerMTok: 0.4,
      enabled: false,
    });
    expect(Object.keys(p).sort()).toEqual(
      ['baseUrl', 'charBudgetPerRequest', 'enabled', 'maxKeysPerRequest', 'model'].sort(),
    );
    expect(p.enabled).toBe(false);
  });
});

describe('getAiSettings', () => {
  it('reads the ai.settings row', async () => {
    findUnique.mockResolvedValueOnce({ value: { enabled: false, maxKeysPerRequest: 7 } });
    const s = await getAiSettings({ fresh: true });
    expect(findUnique).toHaveBeenCalledWith({ where: { key: AI_SETTINGS_KEY } });
    expect(s.enabled).toBe(false);
    expect(s.maxKeysPerRequest).toBe(7);
  });

  it('falls back to defaults when the DB is unavailable', async () => {
    findUnique.mockRejectedValueOnce(new Error('db down'));
    const s = await getAiSettings({ fresh: true });
    expect(s).toEqual(DEFAULT_AI_SETTINGS);
  });
});

describe('getAiApiKey', () => {
  it('prefers the stored BYOK key over env keys', async () => {
    process.env.OPENAI_API_KEY = 'env-openai';
    process.env.AI_GATEWAY_API_KEY = 'env-gateway';
    findUnique.mockResolvedValueOnce({ value: { apiKeyEnc: 'byok' } });
    await expect(getAiApiKey()).resolves.toBe('decrypted:byok');
    expect(findUnique).toHaveBeenCalledWith({ where: { key: AI_SECRETS_SETTING_KEY } });
  });

  it('falls back to OPENAI_API_KEY when no BYOK key is stored', async () => {
    process.env.OPENAI_API_KEY = 'env-openai';
    process.env.AI_GATEWAY_API_KEY = 'env-gateway';
    findUnique.mockResolvedValueOnce({ value: {} });
    await expect(getAiApiKey()).resolves.toBe('env-openai');
  });

  it('falls back to AI_GATEWAY_API_KEY when OPENAI_API_KEY is unset', async () => {
    process.env.AI_GATEWAY_API_KEY = 'env-gateway';
    findUnique.mockResolvedValueOnce(null);
    await expect(getAiApiKey()).resolves.toBe('env-gateway');
  });

  it('falls back to env when the settings row cannot be read', async () => {
    process.env.OPENAI_API_KEY = 'env-openai';
    findUnique.mockRejectedValueOnce(new Error('db down'));
    await expect(getAiApiKey()).resolves.toBe('env-openai');
  });

  it('returns null when nothing is configured', async () => {
    findUnique.mockResolvedValueOnce(null);
    await expect(getAiApiKey()).resolves.toBeNull();
  });
});
