/**
 * P1-09: API keys are stored hashed only.
 *
 * Keys are high-entropy random values (`sk_`/`pub_` + UUID), so an unsalted
 * SHA-256 is enough and keeps lookup a single indexed equality query. The
 * stored form is `sha256$<hex>`; a short preview (`sk_abc…wxyz`) is stored
 * separately for the key lists, because the key itself can no longer be read
 * back from the database.
 */
import { createHash } from 'node:crypto';

export const API_KEY_HASH_PREFIX = 'sha256$';

export function hashApiKey(plain: string): string {
  return API_KEY_HASH_PREFIX + createHash('sha256').update(plain, 'utf8').digest('hex');
}

export function isHashedApiKey(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^sha256\$[0-9a-f]{64}$/.test(value);
}

/** Display preview of a plaintext key, same shape the key lists used before. */
export function apiKeyPreview(plain: string): string {
  return `${plain.slice(0, 6)}…${plain.slice(-4)}`;
}
