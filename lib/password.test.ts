import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, validatePasswordStrength } from './password';

describe('password', () => {
  it('hashes and verifies', () => {
    const h = hashPassword('correct horse battery');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('correct horse battery', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
  });

  it('rejects short passwords', () => {
    expect(validatePasswordStrength('short')).toBeTruthy();
    expect(() => hashPassword('short')).toThrow();
  });
});
