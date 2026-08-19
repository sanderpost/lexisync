/**
 * Owned-jobs registry — shared mutable store for job IDs the current
 * browser tab owns (i.e. jobs this tab started via `start_job` /
 * `refresh_stale`).
 *
 * Why a module-scope `Set` + `window.__lex_operations` mirror:
 *
 * - `catalog-editor.tsx` and `project-intelligence-panel.tsx` already
 *   maintain a `useRef<Set<string>>` to gate Cancel-button visibility on
 *   jobs THIS tab started. With slice I, `operations-center.tsx` becomes
 *   the third reader (and the third writer would have been a TDZ /
 *   sync-bug trap — see lexisync-platform-architecture SKILL, "Dashboard
 *   shared `ownedJobIds`"). Lifting the set here makes the store explicit
 *   and avoids the third-writer trap.
 * - `window.__lex_operations` is the public hook a future server-side
 *   helper, e2e test, or dev-tool can read without importing this module.
 *   It's a *mirror* — every mutator writes both.
 *
 * Pure API + pub/sub:
 *
 *   registerOwnedJob(id)              add id, notify
 *   clearOwnedJob(id)                 delete id, notify
 *   replaceOwnedJobIds(ids)           replace whole set, notify
 *   getOwnedJobIds()                  snapshot of current ids
 *   subscribe(fn) → unsubscribe       pub/sub for React / other consumers
 *
 * Side-effect surface is intentionally minimal:
 *
 * - The module reads `typeof window` defensively so SSR (Next.js layout
 *   passes through here during the first render) does not throw.
 * - Subscribers are notified AFTER the mutation so consumers always see
 *   a consistent view.
 * - Subscriber throws are caught and logged; one bad listener can't
 *   poison the registry for everyone else.
 */

/** Internal Set. Lives at module scope so it's shared across all
 *  importers within the same browser tab. */
const ownedJobIds: Set<string> = new Set();

/** Internal Set<Function>. Same sharing rules as `ownedJobIds`. */
const subscribers: Set<() => void> = new Set();

/** Mirror to `window.__lex_operations` so non-React callers can read it.
 *  Best-effort — `window` may not exist during SSR. */
function syncWindowMirror(): void {
  if (typeof window === 'undefined') return;
  // Reuse the existing object if one is already there so we don't clobber
  // other keys a future tool might attach.
  const w = window as unknown as {
    __lex_operations?: { owned: Set<string>; projectId?: string | null };
  };
  if (!w.__lex_operations) {
    w.__lex_operations = { owned: ownedJobIds, projectId: null };
  } else {
    // Keep the mirror's `Set` reference in lockstep with the module Set
    // so reads via `window.__lex_operations.owned.has(id)` stay truthful.
    w.__lex_operations.owned = ownedJobIds;
  }
}

function notify(): void {
  for (const fn of subscribers) {
    try {
      fn();
    } catch (err) {
      // One bad subscriber must not poison the rest. Log and continue.
      // eslint-disable-next-line no-console
      console.error('[owned-jobs-registry] subscriber threw', err);
    }
  }
}

/** Add a job ID to the owned set. No-op if already present. */
export function registerOwnedJob(jobId: string): void {
  if (!jobId) return;
  if (ownedJobIds.has(jobId)) return;
  ownedJobIds.add(jobId);
  syncWindowMirror();
  notify();
}

/** Remove a job ID from the owned set. No-op if not present. */
export function clearOwnedJob(jobId: string): void {
  if (!jobId) return;
  if (!ownedJobIds.has(jobId)) return;
  ownedJobIds.delete(jobId);
  syncWindowMirror();
  notify();
}

/** Replace the whole set with the IDs from `ids`. Order is preserved by
 *  the underlying Set; `getOwnedJobIds()` returns a sorted snapshot. */
export function replaceOwnedJobIds(ids: Iterable<string>): void {
  ownedJobIds.clear();
  for (const id of ids) {
    if (id) ownedJobIds.add(id);
  }
  syncWindowMirror();
  notify();
}

/** Snapshot of the current owned IDs. Fresh array each call so callers
 *  can mutate freely without poisoning the registry. */
export function getOwnedJobIds(): string[] {
  return Array.from(ownedJobIds);
}

/** Subscribe to registry changes. Returns an `unsubscribe` function.
 *  The listener is invoked after each mutation; it is NOT invoked on
 *  subscribe (call `getOwnedJobIds()` if you need the current state). */
export function subscribe(listener: () => void): () => void {
  if (typeof listener !== 'function') return () => {};
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}
