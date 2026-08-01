import { describe, expect, it } from 'vitest';
import { scopeAllows } from './api-scopes';

describe('scopeAllows', () => {
  it('allows legacy credentials for every need', () => {
    for (const need of ['read', 'write', 'source:write', 'translation:write', 'publish'] as const) {
      expect(scopeAllows(need, [], true)).toBe(true);
    }
  });
  it('allows reads from read or any write scope', () => {
    expect(scopeAllows('read', ['read'])).toBe(true);
    expect(scopeAllows('read', ['publish'])).toBe(true);
    expect(scopeAllows('read', [])).toBe(false);
  });
  it('keeps precise write scopes isolated', () => {
    expect(scopeAllows('source:write', ['source:write'])).toBe(true);
    expect(scopeAllows('source:write', ['translation:write', 'publish'])).toBe(false);
    expect(scopeAllows('translation:write', ['translation:write'])).toBe(true);
    expect(scopeAllows('translation:write', ['source:write', 'publish'])).toBe(false);
    expect(scopeAllows('publish', ['publish'])).toBe(true);
    expect(scopeAllows('publish', ['source:write', 'translation:write'])).toBe(false);
  });
  it('allows compatibility write for any write scope only', () => {
    expect(scopeAllows('write', ['source:write'])).toBe(true);
    expect(scopeAllows('write', ['translation:write'])).toBe(true);
    expect(scopeAllows('write', ['publish'])).toBe(true);
    expect(scopeAllows('write', ['read'])).toBe(false);
  });
});
