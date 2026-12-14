import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetDeprecatedAiEnvWarnings,
  envAiApiKey,
  envAiBaseUrl,
  hasEnvAiApiKey,
} from './ai-env';

const KEYS = ['OPENAI_API_KEY', 'AI_GATEWAY_API_KEY', 'OPENAI_BASE_URL', 'AI_GATEWAY_BASE_URL'];
const bak: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    bak[k] = process.env[k];
    delete process.env[k];
  }
  __resetDeprecatedAiEnvWarnings();
});
afterEach(() => {
  for (const k of KEYS) {
    if (bak[k] === undefined) delete process.env[k];
    else process.env[k] = bak[k];
  }
  vi.restoreAllMocks();
});

describe('deprecated AI_GATEWAY_* aliases (P1-02)', () => {
  it('AI_GATEWAY_API_KEY still works and logs one deprecation warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.AI_GATEWAY_API_KEY = 'legacy-key';
    expect(envAiApiKey()).toBe('legacy-key');
    expect(envAiApiKey()).toBe('legacy-key');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(
      /AI_GATEWAY_API_KEY is deprecated.*OPENAI_API_KEY/,
    );
  });

  it('OPENAI_API_KEY wins over the alias and logs nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.OPENAI_API_KEY = 'current-key';
    process.env.AI_GATEWAY_API_KEY = 'legacy-key';
    expect(envAiApiKey()).toBe('current-key');
    expect(warn).not.toHaveBeenCalled();
  });

  it('AI_GATEWAY_BASE_URL still works and logs one deprecation warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.AI_GATEWAY_BASE_URL = 'https://llm.example/v1';
    expect(envAiBaseUrl()).toBe('https://llm.example/v1');
    expect(envAiBaseUrl()).toBe('https://llm.example/v1');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(
      /AI_GATEWAY_BASE_URL is deprecated.*OPENAI_BASE_URL/,
    );
  });

  it('returns undefined when nothing is set; hasEnvAiApiKey sees the alias without warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(envAiApiKey()).toBeUndefined();
    expect(envAiBaseUrl()).toBeUndefined();
    expect(hasEnvAiApiKey()).toBe(false);
    process.env.AI_GATEWAY_API_KEY = 'legacy-key';
    expect(hasEnvAiApiKey()).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});
