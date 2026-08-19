import { getSession } from '@/lib/session';
import { resolveIsPlatformAdmin } from '@/lib/resolve-admin';
import { groupRunsByUser, type RunWithUser } from '@/lib/operations-center';

/**
 * Operations Center — platform-admin mount in the dashboard layout.
 *
 * Slice J — mount once. The component is intentionally a thin shell: it
 * gates visibility to platform admins, composes the pure `groupRunsByUser`
 * helper from `lib/operations-center.ts`, and renders a single status card.
 * Concrete feed data, polling, and inline drill-downs are the job of slice
 * K+ (each slice tightens the contract without re-mounting the component).
 *
 * Mount contract: app/dashboard/layout.tsx renders exactly one
 * `<OperationsCenter />` per request. Each request reads the session
 * independently, so the component is side-effect-free and safe to mount
 * once. Visibility is gated on `resolveIsPlatformAdmin`; non-admin sessions
 * (or not-logged-in visitors) get `null` so the dashboard tree stays clean
 * for everyone outside the platform-admin audience.
 */
export async function OperationsCenter() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return null;

  const isAdmin = await resolveIsPlatformAdmin(session.userId);
  if (!isAdmin) return null;

  // Slice J ships the mount with an empty run feed — the helper, the
  // platform-admin gate, and the card chrome are what get verified in this
  // slice. Wire-up to live /api/intelligence?action=list_jobs&scope=org
  // lives in a later slice.
  const runs: readonly RunWithUser[] = [];
  const buckets = groupRunsByUser(runs);

  const authenticatedUserCount = buckets.filter((b) => b.userId !== null).length;
  const anonymousBucket = buckets.find((b) => b.userId === null);
  const totalRuns = buckets.reduce((sum, b) => sum + b.runCount, 0);

  return (
    <section
      aria-label="Operations Center"
      className="rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm"
      data-testid="operations-center"
    >
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Operations Center</h2>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
          Platform admin
        </span>
      </header>
      <dl className="grid grid-cols-3 gap-3">
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs uppercase tracking-wide text-slate-500">Runs (30d)</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{totalRuns}</dd>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs uppercase tracking-wide text-slate-500">Active users</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
            {authenticatedUserCount}
          </dd>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs uppercase tracking-wide text-slate-500">Anonymous</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
            {anonymousBucket?.runCount ?? 0}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-slate-500">
        Live feed wires up in a follow-up slice; the aggregation helpers are
        live in <code>lib/operations-center.ts</code>.
      </p>
    </section>
  );
}
