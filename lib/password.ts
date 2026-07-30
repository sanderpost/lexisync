import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEYLEN = 32;

/** scrypt hash → `scrypt$N$r$p$saltB64$keyB64` */
export function hashPassword(plain: string): string {
  if (plain.length < 8) throw new Error('password_too_short');
  if (plain.length > 200) throw new Error('password_too_long');
  const salt = randomBytes(16);
  const key = scryptSync(plain, salt, KEYLEN, SCRYPT_PARAMS);
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function verifyPassword(plain: string, stored: string | null | undefined): boolean {
  if (!stored || !plain) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  try {
    const key = scryptSync(plain, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

export function validatePasswordStrength(plain: string): string | null {
  if (plain.length < 8) return 'Password must be at least 8 characters';
  if (plain.length > 200) return 'Password too long';
  return null;
}
