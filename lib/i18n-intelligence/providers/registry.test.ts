import { describe, expect, it, vi } from 'vitest';
import { DEEPL_PROVIDER_ID } from './deepl';
import { GOOGLE_PROVIDER_ID } from './google';
import { OPENAI_COMPATIBLE_PROVIDER_ID } from './openai-compatible';
import { getProvider } from './registry';

describe('provider registry', () => {
  it('returns DeepL, Google and the OpenAI-compatible provider by id', () => {
    expect(getProvider('deepl').id).toBe(DEEPL_PROVIDER_ID);
    expect(getProvider('google').id).toBe(GOOGLE_PROVIDER_ID);
    expect(getProvider('ai-gateway').id).toBe(OPENAI_COMPATIBLE_PROVIDER_ID);
    expect(getProvider(null).id).toBe(OPENAI_COMPATIBLE_PROVIDER_ID);
    expect(getProvider(undefined).id).toBe(OPENAI_COMPATIBLE_PROVIDER_ID);
  });

  it('falls back to the OpenAI-compatible provider for an unknown id', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(getProvider('no-such-provider').id).toBe(OPENAI_COMPATIBLE_PROVIDER_ID);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
