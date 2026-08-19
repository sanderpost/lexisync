"'use client'";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GetToCdnAction, GetToCdnNext, GetToCdnOutput, GetToCdnStep } from '@/lib/get-to-cdn';

type BannerData = GetToCdnOutput;

const POLL_INTERVAL_ACTIVE_MS = 5_000;
const POLL_INTERVAL_IDLE_MS = 30_000;
/** Hard cap on how long a single intent can stay "pending" before we give up. */
const PENDING_TIMEOUT_MS = 60_000;

type DispatchDetail = {
  intent?: GetToCdnAction['intent'];
  target?: { languageCode?: string };
};

function dispatchAction(detail: DispatchDetail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('lexisync:action', { detail }));
}

function dispatchPublish() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('lexisync:publish'));
}

function statusTone(s: GetToCdnStep['status']): string {
  if (s === 'ok') return 'text-emerald-700';
  if (s === 'warn') return 'text-amber-700';
  return 'text-red-700';
}

const STATUS_ICON: Record<GetToCdnStep['status'], string> = {
  ok: '\u2705',
  warn: '\u26a0\ufe0f',
  block: '\u274c',
};

/**
 * One primary CTA banner. The helper (`lib/get-to-cdn`) returns a `next` field
 * naming the single most useful action; we render it as the big sky-600 button.
 * Remaining attention steps collapse into a compact accordion that only
 * surfaces warn|block rows. Ok steps collapse into a single "N languages ready"
 * summary. The banner never performs write APIs itself — it dispatches
 * `lexisync:action` / `lexisync:publish` and the editor does the work, then
 * polls 5s/30s until the next step clears.
 */
export default function GetToCdnBanner({ projectId }: { projectId: string }) {
  const { t } = useTranslation('dashboard');
  const [data, setData] = useState<BannerData | null>(null);
  const [error, setError] = useState<boolean>(false);
  const [pendingIntent, setPendingIntent] = useState<{
    stepId: string;
    intent: string;
    target?: string;
    startedAt: number;
  } | null>(null);
  const cancelledRef = useRef(false);

  const fetchOnce = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/intelligence?projectId=${encodeURIComponent(projectId)}&action=get_to_cdn`,
        { cache: 'no-store' },
      );
      if (res.status === 304) return; // unchanged
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as BannerData;
      if (cancelledRef.current) return;
      setData(json);
      setError(false);
      // If our pending intent now points at a different step, clear it.
      setPendingIntent((prev) => {
        if (!prev) return prev;
        if (!json.next || json.next.stepId !== prev.stepId) return null;
        return prev;
      });
    } catch {
      if (cancelledRef.current) return;
      setError(true);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    cancelledRef.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (cancelledRef.current) return;
      const interval = data?.ready ? POLL_INTERVAL_IDLE_MS : POLL_INTERVAL_ACTIVE_MS;
      timer = setTimeout(async () => {
        if (typeof document !== 'undefined' && document.hidden) {
          schedule();
          return;
        }
        await fetchOnce();
        schedule();
      }, interval);
    };

    // Initial fetch on mount + interval
    void fetchOnce();
    schedule();

    // Pending timeout — surface a stuck intent after PENDING_TIMEOUT_MS so the
    // user is never left looking at a "thinking…" spinner forever.
    pendingTimer = setInterval(() => {
      setPendingIntent((prev) => {
        if (!prev) return prev;
        if (Date.now() - prev.startedAt > PENDING_TIMEOUT_MS) return null;
        return prev;
      });
    }, 5_000);

    const onVisible = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) return;
      void fetchOnce();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible);
    }

    return () => {
      cancelledRef.current = true;
      if (timer) clearTimeout(timer);
      if (pendingTimer) clearInterval(pendingTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible);
      }
    };
  }, [projectId, fetchOnce, data?.ready]);

  if (!data && !error) {
    return (
      <div
        role="region"
        aria-label={t('getToCdn.label', { defaultValue: 'Get to CDN steps' })}
        className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <p className="mb-2 text-sm font-semibold text-slate-700">
          {t('getToCdn.loading', { defaultValue: '\ud83d\udccd Calculating\u2026' })}
        </p>
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-7 animate-pulse rounded-lg bg-slate-100" aria-hidden="true" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div
        role="region"
        aria-label={t('getToCdn.label', { defaultValue: 'Get to CDN steps' })}
        className="sticky top-0 z-20 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 shadow-sm"
      >
        {t('getToCdn.error', {
          defaultValue: 'Could not compute publishing status \u2014 next poll will retry.',
        })}
      </div>
    );
  }

  // Reaching here means data is loaded.
  const ready = data!.ready;
  const next: GetToCdnNext = data!.next;
  const allSteps = data!.steps;

  // Only render the warn|block rows in the accordion below the CTA. Group ok
  // steps into the "languages ready" summary.
  const attentionSteps = allSteps.filter((s) => s.status !== 'ok');
  const okSteps = allSteps.filter(
    (s) => s.status === 'ok' && (s.kind === 'language' || s.kind === 'source'),
  );
  const readyLabel =
    okSteps.length > 0
      ? t('getToCdn.readyCount', {
          defaultValue: '{{n}} language(s) ready',
          n: okSteps.length,
        })
      : null;

  const ctaLabel = ready
    ? t('getToCdn.ready', { defaultValue: '\u2705 Ready to publish' })
    : next
      ? next.reason
      : t('getToCdn.idle', { defaultValue: 'Nothing to do right now' });

  const ctaActionLabel = ready
    ? t('getToCdn.cta.publish', { defaultValue: 'Publish to production' })
    : next
      ? next.action.label
      : t('getToCdn.cta.ok', { defaultValue: 'All clear' });

  const onClickCta = () => {
    if (ready) {
      dispatchPublish();
      setPendingIntent({
        stepId: 'publish',
        intent: 'publish',
        startedAt: Date.now(),
      });
      void fetchOnce();
      return;
    }
    if (!next) return;
    if (next.action.intent === 'publish') {
      dispatchPublish();
    } else {
      dispatchAction({
        intent: next.action.intent,
        target: next.action.target,
      });
    }
    setPendingIntent({
      stepId: next.stepId,
      intent: next.action.intent,
      target: next.action.target?.languageCode,
      startedAt: Date.now(),
    });
    void fetchOnce();
  };

  const ctaBusy = !!pendingIntent && !ready && next != null && pendingIntent.stepId === next.stepId;

  return (
    <div
      role="region"
      aria-label={t('getToCdn.label', { defaultValue: 'Get to CDN steps' })}
      aria-live="polite"
      className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800">
            {ready
              ? t('getToCdn.headerReady', { defaultValue: 'Next: Publish to CDN' })
              : t('getToCdn.header', { defaultValue: 'Next' })}
            {!ready && ctaLabel ? (
              <span className="ml-1 font-normal text-slate-700">{ctaLabel}</span>
            ) : null}
          </p>
          {readyLabel ? <p className="mt-1 text-xs text-emerald-700">{readyLabel}</p> : null}
        </div>
        <button
          type="button"
          aria-busy={ctaBusy ? 'true' : 'false'}
          aria-label={ctaActionLabel}
          disabled={!ready && !next}
          onClick={onClickCta}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${
            ready
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-sky-600 text-white hover:bg-sky-700'
          }`}
        >
          {ctaBusy ? (
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
              aria-hidden="true"
            />
          ) : null}
          {ctaActionLabel}
        </button>
      </div>

      {attentionSteps.length > 0 ? (
        <details className="mt-3 group" data-testid="get-to-cdn-accordion">
          <summary className="cursor-pointer list-none rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true">▸</span>
              {t('getToCdn.attention', {
                defaultValue: '{{n}} other item(s) still need attention',
                n: attentionSteps.length,
              })}
            </span>
          </summary>
          <ul className="mt-2 space-y-1.5">
            {attentionSteps.map((step) => (
              <li
                key={step.id}
                className="flex items-start gap-3 rounded-lg border border-slate-100 bg-white p-2.5"
              >
                <span className={`text-base ${statusTone(step.status)}`} aria-hidden="true">
                  {STATUS_ICON[step.status]}
                </span>
                <div className="flex-1">
                  <p className="text-xs font-medium text-slate-800">
                    {step.order}. {step.title}
                  </p>
                  <p className="text-[11px] text-slate-500">{step.description}</p>
                  {/* Review rows get a soft "show in editor" link, the primary
                      CTA sits above as approve_all from `next`. */}
                  {step.kind === 'review' ? (
                    <button
                      type="button"
                      className="mt-1 text-[11px] text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1 rounded"
                      onClick={() =>
                        dispatchAction({
                          intent: 'review',
                          target: step.actions.find((a) => a.intent === 'review')?.target,
                        })
                      }
                    >
                      {t('getToCdn.showUnapproved', {
                        defaultValue: 'Show unapproved keys',
                      })}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
