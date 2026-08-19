/**
 * Operations Center — pure aggregation helpers.
 *
 * Side-effect-free building blocks for the platform-admin "operations"
 * dashboard. Each helper operates on plain data so it can be unit-tested
 * without a live database and reused by server components, route handlers,
 * and cron jobs alike.
 *
 * Slice H: groupRunsByUser.
 */

/** Minimal shape the helper needs from a run record. Structural so any
 *  Prisma model (AiTranslateRun today, future variants) fits without a
 *  type dependency on the generated client. */
export interface RunWithUser {
  userId: string | null;
  /** Optional — legacy / system rows may not carry a count. */
  keysTranslated?: number | null;
}

/** One bucket of activity for a single user (or the anonymous bucket). */
export interface UserRunBucket {
  userId: string | null;
  runCount: number;
  keysTranslated: number;
}

/**
 * Group an array of run records by `userId`.
 *
 * - `userId === null` collapses into a single `null` bucket so system /
 *   pre-auth rows stay visible instead of being silently dropped.
 * - `keysTranslated` defaults to `0` when absent or `null`; negative values
 *   are clamped to `0` because the dashboard surfaces this as a counter.
 * - Output is sorted by `runCount` descending, then `userId` ascending
 *   (`null` sorts last) so the result is stable across calls and easy to
 *   page in a UI.
 * - Pure: no I/O, no `Date.now()`, no global state. Safe to call in render.
 */
export function groupRunsByUser(runs: readonly RunWithUser[]): UserRunBucket[] {
  const buckets = new Map<string | null, UserRunBucket>();
  for (const run of runs) {
    let bucket = buckets.get(run.userId);
    if (!bucket) {
      bucket = { userId: run.userId, runCount: 0, keysTranslated: 0 };
      buckets.set(run.userId, bucket);
    }
    bucket.runCount += 1;
    const added = run.keysTranslated ?? 0;
    if (added > 0) bucket.keysTranslated += added;
    else if (added < 0) bucket.keysTranslated += 0;
  }

  return [...buckets.values()].sort((a, b) => {
    // Anonymous bucket always sorts last, regardless of runCount, so the UI
    // can rely on a stable tail position.
    const aAnon = a.userId === null ? 1 : 0;
    const bAnon = b.userId === null ? 1 : 0;
    if (aAnon !== bAnon) return aAnon - bAnon;
    if (a.runCount !== b.runCount) return b.runCount - a.runCount;
    // Same anon flag (both non-null) and same runCount → distinct userIds.
    return a.userId! < b.userId! ? -1 : 1;
  });
}
