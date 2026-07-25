import { describe, it, expect } from 'vitest';
import * as pkg from './index';

describe('package exports', () => {
  it('exposes public API', () => {
    expect(typeof pkg.LexiSyncProvider).toBe('function');
    expect(typeof pkg.useLexiSync).toBe('function');
    expect(typeof pkg.useT).toBe('function');
    expect(typeof pkg.createLexiSyncI18n).toBe('function');
    expect(typeof pkg.resolveConfig).toBe('function');
    expect(pkg.LexiSyncContext).toBeTruthy();
  });
});
