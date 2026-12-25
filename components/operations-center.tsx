'use client';

/**
 * Operations Center — global FAB + drawer.
 *
 * Slice I of the platform-admin / dashboard ops surface. The FAB lives
 * fixed bottom-right across every dashboard page; the drawer opens on
 * click to show every translate job owned by the caller's organization
 * (regardless of which project the user is currently looking at), so a
 * click in Project A can be cancelled from inside Project B.
 *
 * Architecture:
 * - Polling. We GET /api/intelligence?action=list_jobs&scope=org every
 *   5 s when there is at least one active job, every 30 s when there is
 *   none. The poll pause-resumes itself on `document.visibilitychange`
 *   so a background tab doesn't burn API quota.
 * - Cancellation. The route already accepts `{ action: 'cancel_job',
 *   jobId, projectId }`; we read `projectId` off the listed job so the
 *   cancel can be issued from outside the original project's session.
 * - Cancellation (BUG-05). Every active (`queued` / `running` /
 *   `blocked`) job of the caller's organization can be cancelled, also
 *   when it was started in another tab or device or before a reload.
 *   `/api/intelligence` `cancel_job` enforces org membership and the
 *   `translate` permission in every language; `list_jobs&scope=org`
 *   reports `canCancelJobs` so members without that permission see a
 *   read-only label instead of a Cancel button.
 * - Dismissal (BUG-05). Finished jobs (`completed` / `partial` /
 *   `failed` / `cancelled`) get a per-row "x" that hides the row. The
 *   dismissed ids are kept in `localStorage` and pruned to the ids in
 *   the latest fetched list, so they survive closing the drawer and a
 *   reload. Active jobs show Cancel instead of a "x" that would not
 *   cancel anything.
 *
 * i18n:
 * - All copy uses the bundled `editor` namespace (EN + NL), so the
 *   drawer follows the UI language without a published CDN catalog.
 * - `writeTranslationValue` is intentionally untouched — it lives in
 *   `lib/i18n-intelligence/glossary.ts` and is unrelated to UI strings.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EDITOR_NS } from '@/lib/editor-v2/i18n';

// ─── Local types (mirror server shapes; we trust the API contract) ─────────

type JobRow = {
  id: string;
  type: string;
  status: string;
  trigger: string;
  targetLanguages: string[];
  itemCount: number;
  doneCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  projectId: string;
  projectName: string | null;
};

type ListJobsPayload = {
  jobs: JobRow[];
  statusCounts?: Record<string, number>;
  total?: number;
  /** BUG-05: whether the caller may cancel jobs (translate in every language). */
  canCancelJobs?: boolean;
};

const DISMISSED_STORAGE_KEY = 'lexisync.ops.dismissed';

const KNOWN_STATUSES = [
  'queued',
  'running',
  'blocked',
  'completed',
  'partial',
  'failed',
  'cancelled',
] as const;
const KNOWN_TYPES = [
  'auto',
  'bulk',
  'fill_missing',
  'refresh_stale',
  'suggest',
  'variant_generate',
] as const;

/** Dismissed finished-row ids from localStorage (empty when unavailable or malformed). */
function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeDismissed(ids: string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(DISMISSED_STORAGE_KEY);
    else window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    /* storage blocked: dismissal still works for this page view */
  }
}

const ACTIVE_STATUSES = ['queued', 'running', 'blocked'] as const;
type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

const STATUS_COLOR: Record<string, string> = {
  queued: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  running: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  blocked: 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
  completed: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  partial: 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
  failed: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  cancelled: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const POLL_ACTIVE_MS = 5_000;
const POLL_IDLE_MS = 30_000;

function isActiveStatus(status: string): status is ActiveStatus {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

/** Round milliseconds to a compact "1m 23s" / "47s" string. */
function formatEta(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

/** Upper-case language code → flag emoji via the regional-indicator
 *  pair trick (NL → 🇳🇱, EN → 🇬🇧 for EN-GB-ish fallback, etc.). For
 *  codes longer than 2 chars we fall back to the first two letters
 *  (e.g. `en-US` → 🇪🇺… not great, but consistent and avoids blank
 *  chips). */
function languageFlag(code: string): string {
  const trimmed = (code || '').trim().toUpperCase();
  if (!trimmed) return '🌐';
  const a = trimmed.slice(0, 2);
  if (!/^[A-Z]{2}$/.test(a)) return '🌐';
  const A = 0x1f1e6;
  const Z = 0x1f1ff;
  const first = A + (a.charCodeAt(0) - 65);
  const second = A + (a.charCodeAt(1) - 65);
  try {
    return String.fromCodePoint(first, second);
  } catch {
    return '🌐';
  }
}

/** Best-effort ETA. Returns `null` when there isn't enough signal — the
 *  caller renders an em-dash in that case so the row layout stays
 *  stable. */
function estimateEtaMs(job: JobRow, now: number): number | null {
  if (job.status === 'completed' || job.status === 'cancelled') return 0;
  if (!isActiveStatus(job.status)) return null;
  if (!job.startedAt || job.itemCount <= 0) return null;
  const startedAt = Date.parse(job.startedAt);
  if (!Number.isFinite(startedAt)) return null;
  const remaining = job.itemCount - job.doneCount;
  if (remaining <= 0) return 0;
  const elapsed = Math.max(1, now - startedAt);
  // Average per-item time from real progress (doneCount). If we've
  // somehow regressed (itemCount shrank), bail out rather than divide
  // by zero / produce a negative ETA.
  if (job.doneCount <= 0) return null;
  const perItem = elapsed / job.doneCount;
  if (!Number.isFinite(perItem) || perItem <= 0) return null;
  return Math.round(remaining * perItem);
}

export function OperationsCenter({ mode = 'fab' }: { mode?: 'fab' | 'bell' } = {}) {
  const { t } = useTranslation(EDITOR_NS);

  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [canCancelJobs, setCanCancelJobs] = useState(true);
  // Nothing renders before the first poll, so reading storage here cannot
  // cause a hydration mismatch.
  const [dismissed, setDismissed] = useState<string[]>(() =>
    typeof window === 'undefined' ? [] : readDismissed(),
  );
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.hidden;
  });
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  // UI-11: in bell mode the root is an inline top-bar anchor for the popover;
  // outside clicks and Escape close it, like NotificationBell.
  const rootRef = useRef<HTMLDivElement>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);
  const isBell = mode === 'bell';

  // ─── Polling ────────────────────────────────────────────────────────
  // active=true → POLL_ACTIVE_MS, active=false → POLL_IDLE_MS. Pauses
  // when the document is hidden. We refetch immediately whenever the
  // tab returns to the foreground so the drawer reflects current state
  // instead of a stale snapshot.
  const hasActive = useMemo(() => jobs.some((j) => isActiveStatus(j.status)), [jobs]);
  const inFlight = useRef(false);
  // BUG-01: a 4xx (auth/params) will not fix itself by retrying; stop polling
  // instead of spamming the console. Resumes on the next mount / page load.
  const haltedRef = useRef(false);
  const [halted, setHalted] = useState(false);

  const fetchJobs = useCallback(async () => {
    if (inFlight.current || haltedRef.current) return;
    inFlight.current = true;
    try {
      const params = new URLSearchParams({
        action: 'list_jobs',
        scope: 'org',
        limit: '50',
      });
      const res = await fetch(`/api/intelligence?${params.toString()}`);
      if (!res.ok) {
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          haltedRef.current = true;
          setHalted(true);
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error || t('ops.fetchFailed'));
        return;
      }
      const data = (await res.json()) as ListJobsPayload;
      setError(null);
      const list = data.jobs || [];
      setJobs(list);
      setCanCancelJobs(data.canCancelJobs !== false);
      // Keep the stored dismissals small: drop ids no longer in the list.
      setDismissed((prev) => {
        const present = new Set(list.map((j) => j.id));
        const next = prev.filter((id) => present.has(id));
        if (next.length === prev.length) return prev;
        writeDismissed(next);
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('ops.networkError'));
    } finally {
      inFlight.current = false;
    }
  }, [t]);

  useEffect(() => {
    if (hidden || halted) return undefined;
    // Initial fetch (no delay) so the FAB pops in with the right count
    // right after the layout mounts.
    void fetchJobs();
    const interval = window.setInterval(
      () => void fetchJobs(),
      hasActive ? POLL_ACTIVE_MS : POLL_IDLE_MS,
    );
    return () => window.clearInterval(interval);
  }, [hidden, halted, hasActive, fetchJobs]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVis = () => {
      setHidden(document.hidden);
      if (!document.hidden) void fetchJobs();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [fetchJobs]);

  useEffect(() => {
    if (!isBell || !open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isBell, open]);

  // ─── Derived state ──────────────────────────────────────────────────
  const activeJobs = useMemo(() => jobs.filter((j) => isActiveStatus(j.status)), [jobs]);
  const visibleJobs = useMemo(
    () => jobs.filter((j) => !dismissed.includes(j.id)),
    [jobs, dismissed],
  );

  // ─── Actions ────────────────────────────────────────────────────────
  const dismissRow = useCallback((id: string) => {
    setDismissed((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      writeDismissed(next);
      return next;
    });
  }, []);

  const cancelJob = useCallback(
    async (job: JobRow) => {
      if (cancellingId) return;
      const ok = window.confirm(t('ops.cancelConfirm'));
      if (!ok) return;
      setCancellingId(job.id);
      try {
        const res = await fetch('/api/intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: job.projectId,
            action: 'cancel_job',
            jobId: job.id,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setError(body.error || t('ops.cancelFailed'));
          return;
        }
        setError(null);
        await fetchJobs();
      } catch (e) {
        setError(e instanceof Error ? e.message : t('ops.cancelFailed'));
      } finally {
        setCancellingId(null);
      }
    },
    [cancellingId, fetchJobs, t],
  );

  // Don't render anything until polling has delivered at least one
  // response — otherwise the FAB would flash on every cold mount and
  // pop back off again, which is jarring.
  const firstLoadDone = useRef(false);
  useEffect(() => {
    if (!firstLoadDone.current && jobs.length > 0) firstLoadDone.current = true;
  }, [jobs.length]);
  if (!firstLoadDone.current) {
    return null;
  }

  const badgeCount = activeJobs.length;

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={t('ops.regionLabel')}
      aria-live="polite"
      className={
        isBell
          ? 'relative'
          : 'pointer-events-none fixed bottom-4 right-4 z-30 flex flex-col items-end gap-3'
      }
      onKeyDown={
        isBell
          ? (e) => {
              if (e.key === 'Escape' && open) {
                setOpen(false);
                bellButtonRef.current?.focus();
              }
            }
          : undefined
      }
    >
      {open && (
        <div
          className={
            isBell
              ? // BUG-05: on mobile span the viewport (the bell sits left of the avatar,
                // so a right-anchored panel ran off the left edge); anchor to the button from sm up.
                'fixed inset-x-3 top-16 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-[50vh] sm:w-[28rem] dark:border-lx-line dark:bg-lx-surface dark:ring-white/5'
              : 'pointer-events-auto w-[min(28rem,calc(100vw-2rem))] max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5 dark:border-lx-line dark:bg-lx-surface dark:ring-white/5'
          }
          data-testid="ops-drawer"
        >
          <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-lx-line dark:bg-lx-surface">
            <div>
              <h2 className="text-sm font-semibold text-lx-ink">{t('ops.drawerTitle')}</h2>
              <p className="mt-0.5 text-[11px] text-lx-ink-muted">
                {t('ops.drawerSubtitle', { active: badgeCount, total: jobs.length })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('ops.close')}
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent dark:text-slate-400 dark:hover:bg-lx-surface-hover dark:hover:text-slate-200"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </header>

          {error && (
            <div
              role="alert"
              className="mx-3 mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <ul className="divide-y divide-slate-100 dark:divide-lx-line">
            {visibleJobs.length === 0 && (
              <li className="px-4 py-6 text-center text-xs text-lx-ink-muted">{t('ops.empty')}</li>
            )}
            {visibleJobs.map((job) => {
              const pct =
                job.itemCount > 0
                  ? Math.min(100, Math.max(0, Math.round((job.doneCount / job.itemCount) * 100)))
                  : 0;
              const color =
                STATUS_COLOR[job.status] ||
                'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300';
              const active = isActiveStatus(job.status);
              const canCancel = active && canCancelJobs;
              const isCancelling = cancellingId === job.id;
              return (
                <li
                  key={job.id}
                  className="flex flex-col gap-2 px-4 py-3"
                  data-testid="ops-row"
                  data-job-id={job.id}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {job.targetLanguages.length > 0 ? (
                          job.targetLanguages.map((lng) => (
                            <span
                              key={lng}
                              className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-lx-surface-subtle dark:text-slate-200"
                              title={lng}
                            >
                              <span aria-hidden="true">{languageFlag(lng)}</span>
                              <span className="font-mono uppercase">{lng}</span>
                            </span>
                          ))
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-lx-surface-subtle dark:text-slate-300">
                            <span aria-hidden="true">🌐</span>
                            <span>—</span>
                          </span>
                        )}
                        <span className="truncate text-xs font-medium text-lx-ink">
                          {job.projectName || job.projectId}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">
                          {(KNOWN_TYPES as readonly string[]).includes(job.type)
                            ? t(`ops.type.${job.type}`)
                            : job.type}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`rounded px-1.5 py-0.5 font-medium ${color}`}>
                          {(KNOWN_STATUSES as readonly string[]).includes(job.status)
                            ? t(`ops.status.${job.status}`)
                            : job.status}
                        </span>
                      </div>
                    </div>
                    {!active && (
                      <button
                        type="button"
                        onClick={() => dismissRow(job.id)}
                        aria-label={t('ops.dismiss')}
                        className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent dark:text-slate-400 dark:hover:bg-lx-surface-hover dark:hover:text-slate-200"
                      >
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('ops.progressLabel', {
                        done: job.doneCount,
                        total: job.itemCount,
                      })}
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-lx-surface-subtle"
                    >
                      <div
                        className="h-full bg-sky-500 transition-[width] duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {pct}%
                    </span>
                    <span className="w-16 shrink-0 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <EtaCell job={job} />
                    </span>
                  </div>

                  <div className="flex items-center justify-end">
                    {canCancel ? (
                      <button
                        type="button"
                        onClick={() => void cancelJob(job)}
                        disabled={isCancelling}
                        className="inline-flex min-h-8 items-center rounded border border-red-200 bg-white px-3 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-900 dark:bg-lx-surface-subtle dark:text-red-300 dark:hover:bg-red-950/50"
                      >
                        {isCancelling ? t('ops.cancelling') : t('ops.cancel')}
                      </button>
                    ) : active ? (
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        {t('ops.readOnly')}
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {badgeCount > 0 && mode === 'bell' && (
        <button
          ref={bellButtonRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t('ops.fabOpen', { count: badgeCount })}
          title={t('ops.drawerTitle')}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent dark:text-slate-200 dark:hover:bg-lx-surface-hover"
          data-testid="ops-bell"
        >
          <Activity size={18} aria-hidden="true" />
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white"
          >
            {badgeCount}
          </span>
        </button>
      )}
      {badgeCount > 0 && mode === 'fab' && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? t('ops.fabClose') : t('ops.fabOpen', { count: badgeCount })}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent"
        >
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 animate-spin rounded-full border-2 border-white/40 border-t-white"
          />
          <span>{t('ops.fabLabel', { count: badgeCount })}</span>
          <span
            aria-hidden="true"
            className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-white/15 dark:bg-slate-700/60 px-1.5 text-[11px] font-semibold"
          >
            {badgeCount}
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * Live ETA — keeps re-rendering every second while the drawer is open so
 * the "1m 23s" countdown stays current. Hidden when the tab is in the
 * background or the ETA isn't computable.
 */
function EtaCell({ job }: { job: JobRow }) {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    if (document.hidden) return undefined;
    if (!isActiveStatus(job.status)) return undefined;
    if (!job.startedAt) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [job.status, job.startedAt]);
  if (!isActiveStatus(job.status)) return <>—</>;
  const ms = estimateEtaMs(job, now);
  if (ms === null) return <>—</>;
  return <>{formatEta(ms)}</>;
}

export default OperationsCenter;
