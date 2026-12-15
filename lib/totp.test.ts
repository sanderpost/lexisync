import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashGeneratedRecoveryCode,
  hashRecoveryCode,
  hotp,
  normalizeRecoveryCode,
  normalizeTotpCode,
  openTotpSecret,
  otpauthUri,
  totpQrSvg,
  recoveryCodeMatches,
  RECOVERY_CODE_COUNT,
  sealTotpSecret,
  verifyTotp,
} from './totp';

/**
 * RFC 6238 appendix B, SHA-1. The key is the ASCII string and the counter is floor(time / 30).
 * The RFC table is 8 digits (94287082, 07081804, 14050471, 89005924, 69279037, 65353130);
 * authenticator apps use the last 6.
 */
const RFC_KEY = Buffer.from('12345678901234567890', 'ascii');
const RFC: [number, string][] = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
];

describe('TOTP (P2-08)', () => {
  it('matches the RFC 6238 SHA-1 vectors', () => {
    for (const [time, code] of RFC) {
      expect(hotp(RFC_KEY, Math.floor(time / 30))).toBe(code);
    }
  });

  it('encodes and decodes base32, including a short input and padding', () => {
    expect(base32Encode(Buffer.from('foo'))).toBe('MZXW6');
    expect(base32Decode('MZXW6')).toEqual(Buffer.from('foo'));
    expect(base32Decode('mzxw6===')).toEqual(Buffer.from('foo'));
    expect(base32Decode('MZ XW6')).toEqual(Buffer.from('foo'));
    expect(base32Encode(Buffer.from([0xff]))).toBe('74');
    expect(base32Decode('')).toEqual(Buffer.alloc(0));
    expect(() => base32Decode('1')).toThrow('invalid_base32');
  });

  it('accepts a current code and one step of clock skew, and rejects the rest', () => {
    const secret = base32Encode(RFC_KEY);
    const now = 59 * 1000;
    const code = hotp(RFC_KEY, Math.floor(59 / 30));
    expect(verifyTotp(secret, code, now)).toBe(true);
    expect(verifyTotp(secret, ` ${code.slice(0, 3)} ${code.slice(3)} `, now)).toBe(true);
    expect(verifyTotp(secret, '000000', now)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
    expect(verifyTotp('not-base32!!', code, now)).toBe(false);
    expect(verifyTotp('', code, now)).toBe(false);
    // counter 0: the previous step is skipped rather than going negative
    const atEpoch = hotp(RFC_KEY, 0);
    expect(verifyTotp(secret, atEpoch, 0)).toBe(true);
    expect(verifyTotp(secret, hotp(RFC_KEY, 2), 0)).toBe(false);
  });

  it('builds an otpauth URI and a secret an authenticator can check', async () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const uri = otpauthUri('a@b.nl', secret);
    expect(uri.startsWith('otpauth://totp/LexiSync:a%40b.nl?')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('algorithm=SHA1');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
    expect(uri).toContain('issuer=LexiSync');
    const code = hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
    expect(verifyTotp(secret, code)).toBe(true);
    expect(normalizeTotpCode('12 34 56')).toBe('123456');
    expect(normalizeTotpCode('1234567')).toBeNull();
    const svg = await totpQrSvg(uri);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain(secret);
  });

  it('seals the secret so the stored value is not the secret', () => {
    const secret = generateTotpSecret();
    const sealed = sealTotpSecret(secret);
    expect(sealed).not.toContain(secret);
    expect(openTotpSecret(sealed)).toBe(secret);
    expect(openTotpSecret('not-a-payload')).toBeNull();
    expect(openTotpSecret('')).toBeNull();
  });

  it('issues ten dashed recovery codes and stores only a hash', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    for (const code of codes) {
      expect(code).toMatch(
        /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/,
      );
      const hash = hashRecoveryCode(code);
      expect(hashGeneratedRecoveryCode(code)).toBe(hash);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(hash).not.toBe(code);
      expect(recoveryCodeMatches(code.toLowerCase(), hash!)).toBe(true);
      expect(recoveryCodeMatches(code.replace('-', ''), hash!)).toBe(true);
      expect(recoveryCodeMatches(` ${code.slice(0, 5)} ${code.slice(6)} `, hash!)).toBe(true);
    }
    expect(new Set(codes).size).toBe(codes.length);
    const hash = hashRecoveryCode(codes[0])!;
    expect(recoveryCodeMatches(codes[1], hash)).toBe(false);
    expect(recoveryCodeMatches('short', hash)).toBe(false);
    expect(recoveryCodeMatches(codes[0], 'abcd')).toBe(false);
    expect(recoveryCodeMatches(codes[0], 'zz')).toBe(false);
    expect(hashRecoveryCode('OOOOOOOOOO')).toBeNull();
    expect(normalizeRecoveryCode('abc')).toBeNull();
    expect(recoveryCodeMatches('abc', hash)).toBe(false);
  });

  it('does not log, and its errors do not carry a secret or a code', () => {
    const src = readFileSync(path.join(__dirname, 'totp.ts'), 'utf8');
    expect(src).not.toMatch(/console\./);
    expect(() => base32Decode('SECRET-VALUE!!')).toThrow('invalid_base32');
  });
});
