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
 * - Ownership. Only jobs this tab started (entries in the shared
 *   `ownedJobIds` registry from `owned-jobs-registry.ts`) get a Cancel
 *   button — other-org jobs are read-only here.
 * - Dismissal. The per-row "x" only hides the row from the drawer
 *   (local React state). It does NOT cancel the underlying job, and it
 *   does NOT survive a drawer close because dismissal is intentionally
 *   ephemeral — a dismissed row is still in the registry and will still
 *   get polled.
 *
 * i18n:
 * - All copy goes through `t(key, { defaultValue })`. We pull from the
 *   'dashboard' namespace, matching the intelligence panel.
 * - `writeTranslationValue` is intentionally untouched — it lives in
 *   `lib/i18n-intelligence/glossary.ts` and is unrelated to UI strings.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { subscribe as subscribeOwnedJobs, getOwnedJobIds } from '@/components/owned-jobs-registry';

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
};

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
  const { t } = useTranslation('dashboard');

  // Pulled-once subscription: the registry notifies on mutation so the
  // FAB can re-evaluate Cancel-button eligibility immediately when a
  // panel starts a job (instead of waiting for the next poll).
  const [ownedIds, setOwnedIds] = useState<string[]>(getOwnedJobIds());
  useEffect(() => {
    return subscribeOwnedJobs(() => setOwnedIds(getOwnedJobIds()));
  }, []);

  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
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
        setError(body.error || t('ops.fetchFailed', { defaultValue: 'Could not load operations' }));
        return;
      }
      const data = (await res.json()) as ListJobsPayload;
      setError(null);
      setJobs(data.jobs || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error');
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
  const ownedSet = useMemo(() => new Set(ownedIds), [ownedIds]);

  // ─── Actions ────────────────────────────────────────────────────────
  const dismissRow = useCallback((id: string) => {
    setDismissed((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const cancelJob = useCallback(
    async (job: JobRow) => {
      if (cancellingId) return;
      const ok = window.confirm(t('ops.cancelConfirm', { defaultValue: 'Cancel this job?' }));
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
          setError(body.error || 'Cancel failed');
          return;
        }
        setError(null);
        // Drop from the owned set so the row collapses back to read-only
        // immediately (registry listener will refresh the next render).
        setDismissed((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
        await fetchJobs();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Cancel failed');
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
      aria-label={t('ops.regionLabel', { defaultValue: 'Operations center' })}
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
              ? 'absolute right-0 top-full z-50 mt-2 w-[min(28rem,calc(100vw-1.5rem))] max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5 dark:border-lx-line dark:bg-lx-surface dark:ring-white/5'
              : 'pointer-events-auto w-[min(28rem,calc(100vw-2rem))] max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5 dark:border-lx-line dark:bg-lx-surface dark:ring-white/5'
          }
          data-testid="ops-drawer"
        >
          <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-lx-line dark:bg-lx-surface">
            <div>
              <h2 className="text-sm font-semibold text-lx-ink">
                {t('ops.drawerTitle', { defaultValue: 'Operations center' })}
              </h2>
              <p className="mt-0.5 text-[11px] text-lx-ink-muted">
                {t('ops.drawerSubtitle', {
                  defaultValue: '{{active}} active · {{total}} total across your organization',
                  active: badgeCount,
                  total: jobs.length,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('ops.close', { defaultValue: 'Close operations center' })}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-slate-400 dark:hover:bg-lx-surface-hover dark:hover:text-slate-200"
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
              <li className="px-4 py-6 text-center text-xs text-lx-ink-muted">
                {t('ops.empty', { defaultValue: 'No jobs to show.' })}
              </li>
            )}
            {visibleJobs.map((job) => {
              const pct =
                job.itemCount > 0
                  ? Math.min(100, Math.max(0, Math.round((job.doneCount / job.itemCount) * 100)))
                  : 0;
              const color =
                STATUS_COLOR[job.status] ||
                'bg-slate-100 dark:bg-lx-surface-subtle text-slate-600 dark:text-slate-300';
              const canCancel = ownedSet.has(job.id) && isActiveStatus(job.status);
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
                        <span className="font-mono">{job.type}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`rounded px-1.5 py-0.5 font-medium ${color}`}>
                          {job.status}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => dismissRow(job.id)}
                      aria-label={t('ops.dismiss', {
                        defaultValue: 'Dismiss this row',
                      })}
                      className="rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-slate-400 dark:hover:bg-lx-surface-hover dark:hover:text-slate-200"
                    >
                      <span aria-hidden="true">✕</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('ops.progressLabel', {
                        defaultValue: '{{done}} of {{total}} items',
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
                        className="rounded border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-900 dark:bg-lx-surface-subtle dark:text-red-300 dark:hover:bg-red-950/50"
                      >
                        {isCancelling
                          ? t('ops.cancelling', { defaultValue: 'Cancelling…' })
                          : t('ops.cancel', { defaultValue: 'Cancel' })}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        {ownedSet.has(job.id)
                          ? t('ops.readOnly', {
                              defaultValue: 'Read-only',
                            })
                          : t('ops.notOwned', {
                              defaultValue: 'Started elsewhere',
                            })}
                      </span>
                    )}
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
          aria-label={t('ops.fabOpen', {
            defaultValue: 'Open operations center ({{count}} active)',
            count: badgeCount,
          })}
          title={t('ops.drawerTitle', { defaultValue: 'Operations center' })}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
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
          aria-label={
            open
              ? t('ops.fabClose', { defaultValue: 'Close operations center' })
              : t('ops.fabOpen', {
                  defaultValue: 'Open operations center ({{count}} active)',
                  count: badgeCount,
                })
          }
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 animate-spin rounded-full border-2 border-white/40 border-t-white"
          />
          <span>
            {t('ops.fabLabel', {
              defaultValue: 'Operations · {{count}}',
              count: badgeCount,
            })}
          </span>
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
