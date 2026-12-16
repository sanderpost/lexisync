import { createSign, generateKeyPairSync, type JsonWebKey, type KeyObject } from 'crypto';
import { describe, expect, it } from 'vitest';
import { verifyOidcIdToken, type Jwks } from './jwt';

function jwkOf(
  key: KeyObject,
  extra: Partial<JsonWebKey> & { kid?: string; alg?: string; use?: string },
) {
  return { ...key.export({ format: 'jwk' }), ...extra };
}

function sign(
  alg: 'RS256' | 'ES256',
  key: KeyObject,
  payload: Record<string, unknown>,
  kid: string,
) {
  const header = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${header}.${body}`;
  const nodeAlg = alg === 'RS256' ? 'RSA-SHA256' : 'SHA256';
  const signature = createSign(nodeAlg)
    .update(input)
    .sign(alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key)
    .toString('base64url');
  return `${input}.${signature}`;
}

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const rsaJwk = jwkOf(rsa.publicKey, { kid: 'rsa-1', alg: 'RS256', use: 'sig' });
const ecJwk = jwkOf(ec.publicKey, { kid: 'ec-1', alg: 'ES256', use: 'sig' });

const nowSec = 1_700_000_000;
const nonce = 'nonce-value-with-enough-length';

function payload(over: Record<string, unknown> = {}) {
  return {
    iss: 'https://id.example.com/realms/lexisync',
    aud: 'lexisync',
    exp: nowSec + 300,
    iat: nowSec,
    nonce,
    sub: 'user-1',
    email: 'Ada@Example.com',
    email_verified: true,
    name: 'Ada Lovelace',
    ...over,
  };
}

function check(
  token: string,
  jwks: Jwks = { keys: [rsaJwk] },
  over: { issuer?: string; audience?: string; nonce?: string } = {},
) {
  return verifyOidcIdToken(token, {
    jwks,
    issuer: over.issuer ?? 'https://id.example.com/realms/lexisync',
    audience: over.audience ?? 'lexisync',
    nonce: over.nonce ?? nonce,
    now: nowSec * 1000,
  });
}

describe('OIDC id_token (P2-09)', () => {
  it('accepts an RS256 token and normalizes the email', () => {
    const claims = check(sign('RS256', rsa.privateKey, payload(), 'rsa-1'));
    expect(claims).toEqual({
      sub: 'user-1',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada Lovelace',
    });
  });

  it('accepts ES256, a string email_verified, and a name built from given and family', () => {
    const claims = check(
      sign(
        'ES256',
        ec.privateKey,
        payload({ email_verified: 'true', name: '  ', given_name: 'Ada', family_name: 'Lovelace' }),
        'ec-1',
      ),
      { keys: [ecJwk] },
    );
    expect(claims.emailVerified).toBe(true);
    expect(claims.name).toBe('Ada Lovelace');
  });

  it('accepts an audience array only when azp is this client, within clock skew', () => {
    const token = sign(
      'RS256',
      rsa.privateKey,
      payload({ aud: ['lexisync', 'other'], azp: 'lexisync', exp: nowSec - 30, nbf: nowSec - 10 }),
      'rsa-1',
    );
    expect(check(token).sub).toBe('user-1');
  });

  it('uses the only signing key when the token has no kid', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload())).toString('base64url');
    const input = `${header}.${body}`;
    const signature = createSign('RSA-SHA256')
      .update(input)
      .sign(rsa.privateKey)
      .toString('base64url');
    const { kid: _kid, ...noKid } = rsaJwk;
    expect(check(`${input}.${signature}`, { keys: [noKid] }).emailVerified).toBe(true);
  });

  it('rejects none, a bad signature, the wrong issuer, audience, nonce, expiry and subject', () => {
    const good = sign('RS256', rsa.privateKey, payload(), 'rsa-1');
    const [h, p] = good.split('.');
    expect(() => check(`${h}.${p}.not-a-signature`)).toThrow('oidc_token_invalid');

    const none = `${Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')}.${p}.x`;
    expect(() => check(none)).toThrow('oidc_token_invalid');
    const crit = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'rsa-1', crit: ['bork'] })).toString('base64url')}.${p}.${good.split('.')[2]}`;
    expect(() => check(crit)).toThrow('oidc_token_invalid');

    expect(() => check(good, { keys: [rsaJwk] }, { issuer: 'https://evil.example' })).toThrow(
      'oidc_token_invalid',
    );
    expect(() => check(sign('RS256', rsa.privateKey, payload({ aud: 'other' }), 'rsa-1'))).toThrow(
      'oidc_token_invalid',
    );
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload({ aud: ['lexisync', 'other'] }), 'rsa-1')),
    ).toThrow('oidc_token_invalid');
    expect(() => check(sign('RS256', rsa.privateKey, payload({ azp: 'other' }), 'rsa-1'))).toThrow(
      'oidc_token_invalid',
    );
    expect(() => check(good, { keys: [rsaJwk] }, { nonce: 'other-nonce-value' })).toThrow(
      'oidc_token_invalid',
    );
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload({ exp: nowSec - 120 }), 'rsa-1')),
    ).toThrow('oidc_token_invalid');
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload({ nbf: nowSec + 120 }), 'rsa-1')),
    ).toThrow('oidc_token_invalid');
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload({ iat: nowSec + 120 }), 'rsa-1')),
    ).toThrow('oidc_token_invalid');
    expect(() => check(sign('RS256', rsa.privateKey, payload({ sub: '' }), 'rsa-1'))).toThrow(
      'oidc_token_invalid',
    );
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload({ nonce: 'short' }), 'rsa-1')),
    ).toThrow('oidc_token_invalid');
  });

  it('rejects a missing key, an encryption key, two keys without a kid, and a malformed token', () => {
    expect(() => check(sign('RS256', rsa.privateKey, payload(), 'missing'))).toThrow(
      'oidc_token_invalid',
    );
    expect(() =>
      check(sign('RS256', rsa.privateKey, payload(), 'rsa-1'), {
        keys: [{ ...rsaJwk, use: 'enc' }],
      }),
    ).toThrow('oidc_token_invalid');
    const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload())).toString('base64url');
    const input = `${header}.${body}`;
    const signature = createSign('RSA-SHA256')
      .update(input)
      .sign(rsa.privateKey)
      .toString('base64url');
    const { kid: _kid, ...noKid } = rsaJwk;
    expect(() => check(`${input}.${signature}`, { keys: [noKid, { ...noKid }] })).toThrow(
      'oidc_token_invalid',
    );
    expect(() => check('not-a-jwt')).toThrow('oidc_token_invalid');
    expect(() => check('a.b')).toThrow('oidc_token_invalid');
    expect(() => check(`${header}.${body}.`)).toThrow('oidc_token_invalid');
    expect(() => check('')).toThrow('oidc_token_invalid');
    expect(
      check(sign('RS256', rsa.privateKey, payload({ email: '   ' }), 'rsa-1')).email,
    ).toBeNull();
  });

  it('treats a false email_verified as unverified and does not throw the token', () => {
    const token = sign('RS256', rsa.privateKey, payload({ email_verified: false }), 'rsa-1');
    const claims = check(token);
    expect(claims.emailVerified).toBe(false);
    expect(claims.email).toBe('ada@example.com');
    try {
      check('nope');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toBe('oidc_token_invalid');
      expect((e as Error).message).not.toContain('nope');
    }
  });
});
