import { describe, expect, it } from 'vitest';
import { pkceChallenge, randomUrlToken, safeEqual } from './pkce';

describe('OIDC PKCE (P2-09)', () => {
  it('builds an S256 verifier and a constant-time compare', () => {
    const verifier = randomUrlToken();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const challenge = pkceChallenge(verifier);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).not.toBe(verifier);
    expect(pkceChallenge(verifier)).toBe(challenge);
    expect(safeEqual(verifier, verifier)).toBe(true);
    expect(safeEqual(verifier, `${verifier}x`)).toBe(false);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
  });
});
