import { describe, it, expect } from 'vitest';
import * as pkg from './index';

describe('package exports', () => {
  it('exposes setup utility only', () => {
    // LexiSyncProvider/useLexiSync/useT are gone — consumers should use
    // react-i18next's I18nextProvider + useTranslation directly. createLexiSyncI18n
    // is the only thing this package provides now.
    expect(typeof pkg.createLexiSyncI18n).toBe('function');
    expect(typeof pkg.resolveConfig).toBe('function');
    // The removed exports must not be reachable.
    expect((pkg as Record<string, unknown>).LexiSyncProvider).toBeUndefined();
    expect((pkg as Record<string, unknown>).useLexiSync).toBeUndefined();
    expect((pkg as Record<string, unknown>).useT).toBeUndefined();
  });
});
