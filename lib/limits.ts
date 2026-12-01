/**
 * Operator-configurable limits for self-hosted LexiSync.
 *
 * Every cap is unlimited by default (`-1`). Set the matching env var to a
 * positive integer to enforce it.
 */

export const UNLIMITED = -1;

export interface Limits {
  maxProjects: number;
  maxKeys: number;
  maxLanguages: number;
  maxNamespaces: number;
  /** Max UTF-8 bytes per single translation value. */
  maxValueBytes: number;
  /** Max UTF-8 bytes written in one request. */
  maxStorageBytes: number;
  /** Max source-language words added in one request. */
  maxSourceWords: number;
  /** CDN reads per project per rolling hour. */
  cdnReadsPerHour: number;
  /** CDN reads per client IP per rolling hour (abuse guard). */
  cdnReadsPerIpPerHour: number;
  /** Monthly AI spend cap in cents (org override wins). null = no cap. */
  aiBudgetMonthlyCents: number | null;
  /** Per-run AI spend cap in cents (org override wins). null = no cap. */
  aiBudgetPerRunCents: number | null;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function optionalIntEnv(name: string): number | null {
  const n = intEnv(name, UNLIMITED);
  return n < 0 ? null : n;
}

export function getLimits(): Limits {
  return {
    maxProjects: intEnv('LIMIT_MAX_PROJECTS', UNLIMITED),
    maxKeys: intEnv('LIMIT_MAX_KEYS', UNLIMITED),
    maxLanguages: intEnv('LIMIT_MAX_LANGUAGES', UNLIMITED),
    maxNamespaces: intEnv('LIMIT_MAX_NAMESPACES', UNLIMITED),
    maxValueBytes: intEnv('LIMIT_MAX_VALUE_BYTES', UNLIMITED),
    maxStorageBytes: intEnv('LIMIT_MAX_STORAGE_BYTES', UNLIMITED),
    maxSourceWords: intEnv('LIMIT_MAX_SOURCE_WORDS', UNLIMITED),
    cdnReadsPerHour: intEnv('LIMIT_CDN_READS_PER_HOUR', UNLIMITED),
    cdnReadsPerIpPerHour: intEnv('LIMIT_CDN_READS_PER_IP_PER_HOUR', 2_000),
    aiBudgetMonthlyCents: optionalIntEnv('AI_BUDGET_MONTHLY_CENTS'),
    aiBudgetPerRunCents: optionalIntEnv('AI_BUDGET_PER_RUN_CENTS'),
  };
}

export function isUnlimited(n: number): boolean {
  return n < 0;
}

/** True when `current + add` stays within `max` (always true when unlimited). */
export function withinLimit(current: number, add: number, max: number): boolean {
  if (isUnlimited(max)) return true;
  return current + add <= max;
}

export function utf8Bytes(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

/** Simple word count for source-language quota (whitespace-separated tokens). */
export function countWords(s: string): number {
  const t = s.trim();
  if (!t) return 0;
  return t.split(/\s+/).filter(Boolean).length;
}

export function limitMessage(what: string, max: number, envVar: string): string {
  return `${what} limit reached (${max}). This limit is set by your LexiSync administrator via ${envVar}.`;
}
