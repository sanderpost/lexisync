/**
 * P2-08: TOTP (RFC 6238, SHA-1, 30s, 6 digits) and recovery codes.
 *
 * The secret is sealed with lib/secrets-crypto before it is stored. Recovery
 * codes are stored only as SHA-256 of the normalized code. This module does
 * not log, and its error text never includes a secret or a code.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import QRCode from 'qrcode';
import { decryptSecret, encryptSecret } from '@/lib/secrets-crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** No 0/O or 1/I, 32 characters so a random byte's low 5 bits are unbiased. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STEP_SEC = 30;
const DIGITS = 6;
const WINDOW = 1;

export const RECOVERY_CODE_COUNT = 10;
export const TOTP_ISSUER = 'LexiSync';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) throw new Error('invalid_base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** HOTP (RFC 4226) with SHA-1, 6 digits. `counter` is a non-negative integer. */
export function hotp(key: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** Six digits, spaces ignored. Anything else is not a TOTP code. */
export function normalizeTotpCode(code: string): string | null {
  const digits = code.replace(/\s+/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * True when `code` matches the secret at `now`, or one step either side.
 * A bad secret or a bad code is false. The secret is not included in any error.
 */
export function verifyTotp(secret: string, code: string, now = Date.now()): boolean {
  const digits = normalizeTotpCode(code);
  if (!digits) return false;
  let key: Buffer;
  try {
    key = base32Decode(secret);
  } catch {
    return false;
  }
  if (key.length === 0) return false;
  const counter = Math.floor(now / 1000 / STEP_SEC);
  for (let delta = -WINDOW; delta <= WINDOW; delta++) {
    const step = counter + delta;
    if (step < 0) continue;
    const expected = hotp(key, step);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(digits))) return true;
  }
  return false;
}

/** otpauth URI for an authenticator app. The secret is the base32 value. */
export function otpauthUri(email: string, secret: string, issuer = TOTP_ISSUER): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SEC),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** `XXXXX-XXXXX`. The dashed form is what the user sees; the hash uses the 10 letters. */
export function generateRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const bytes = randomBytes(10);
    let raw = '';
    for (let i = 0; i < 10; i++) raw += RECOVERY_ALPHABET[bytes[i] & 31];
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** Uppercase, dashes and spaces removed. Null when it is not a recovery code. */
export function normalizeRecoveryCode(code: string): string | null {
  const clean = code.replace(/[\s-]/g, '').toUpperCase();
  if (clean.length !== 10) return null;
  for (const ch of clean) {
    if (!RECOVERY_ALPHABET.includes(ch)) return null;
  }
  return clean;
}

/** SHA-256 hex of the normalized code, or null when the code is not usable. */
export function hashRecoveryCode(code: string): string | null {
  const norm = normalizeRecoveryCode(code);
  if (!norm) return null;
  return createHash('sha256').update(norm).digest('hex');
}

/** Hash of a code this module generated (`XXXXX-XXXXX`). It is always usable. */
export function hashGeneratedRecoveryCode(code: string): string {
  return createHash('sha256').update(code.replace(/-/g, '')).digest('hex');
}

/** Compare a typed code with a stored hash. A bad code or a bad hash is false. */
export function recoveryCodeMatches(code: string, hash: string): boolean {
  const gotHex = hashRecoveryCode(code);
  if (!gotHex || !/^[0-9a-f]{64}$/.test(hash)) return false;
  return timingSafeEqual(Buffer.from(gotHex, 'hex'), Buffer.from(hash, 'hex'));
}

/** SVG QR of an otpauth URI. The markup does not contain the secret as text. */
export async function totpQrSvg(uri: string): Promise<string> {
  return QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
}

export function sealTotpSecret(secret: string): string {
  return encryptSecret(secret);
}

/** The plaintext secret, or null when the payload is not a valid ciphertext. */
export function openTotpSecret(payload: string): string | null {
  try {
    return decryptSecret(payload);
  } catch {
    return null;
  }
}
