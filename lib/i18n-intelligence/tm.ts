/**
 * Translation memory normalisation + hashing (Phase 3).
 *
 * Pure helpers — Prisma I/O lives in the job runner (not exported here).
 * `normalizeTmSource` is suitable for both display and exact-match keys;
 * `hashTmSource` always hashes the *normalized* form so whitespace/case
 * variations collapse to the same key.
 */
import { createHash } from 'crypto';

export function normalizeTmSource(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function hashTmSource(text: string): string {
  const normalized = normalizeTmSource(text);
  return createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 32);
}
