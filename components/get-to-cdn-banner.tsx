"'use client'";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GetToCdnAction, GetToCdnOutput, GetToCdnStep } from '@/lib/get-to-cdn';

type BannerData = GetToCdnOutput;

const POLL_INTERVAL_ACTIVE_MS = 5_000;
const POLL_INTERVAL_IDLE_MS = 30_000;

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

const STATUS_ICON: Record<GetToCdnStep['status'], string> = {
  ok: '\u2705',
  warn: '\u26a0\ufe0f',
  block: '\u274c',
};

function statusTone(s: GetToCdnStep['status']): string {
  if (s === 'ok') return 'text-emerald-700';
  if (s === 'warn') return 'text-amber-700';
  return 'text-red-700';
}

export default function GetToCdnBanner({ projectId }: { projectId: string }) {
  const { t } = useTranslation('dashboard');
  const [data, setData] = useState<BannerData | null>(null);
  const [error, setError] = useState<boolean>(false);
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
    } catch {
      if (cancelledRef.current) return;
      setError(true);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    cancelledRef.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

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
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible);
      }
    };
  }, [projectId, fetchOnce, data?.ready]);

  if (!data && !error) {
    // Loading skeleton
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

  // Reaching here means data is loaded
  const ready = data!.ready;
  const blockingSteps = data!.steps.filter((s) => s.kind !== 'publish' && s.status !== 'ok');
  const stepCount = blockingSteps.length;

  const header = ready
    ? t('getToCdn.ready', { defaultValue: '\u2705 Ready to publish' })
    : t('getToCdn.stepsToGo', {
        defaultValue: '\ud83d\udccd Get to CDN: {{count}} step(s) to go',
        count: stepCount,
      });

  return (
    <div
      role="region"
      aria-label={t('getToCdn.label', { defaultValue: 'Get to CDN steps' })}
      aria-live="polite"
      className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <p className="mb-3 text-sm font-semibold text-slate-800">{header}</p>
      <ol className="space-y-2">
        {data!.steps.map((step) => (
          <li
            key={step.id}
            className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3"
          >
            <span className={`text-base ${statusTone(step.status)}`} aria-hidden="true">
              {STATUS_ICON[step.status]}
            </span>
            <div className="flex-1">
              <p className="text-sm font-medium text-slate-800">
                {step.order}. {step.title}
              </p>
              <p className="text-xs text-slate-500">{step.description}</p>
              {step.counts &&
              Object.entries(step.counts).some(([, v]) => v !== undefined && v > 0) ? (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {step.counts.empty ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                      {step.counts.empty} empty
                    </span>
                  ) : null}
                  {step.counts.stale ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      {step.counts.stale} stale
                    </span>
                  ) : null}
                  {step.counts.unapproved ? (
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-800">
                      {step.counts.unapproved} unapproved
                    </span>
                  ) : null}
                  {step.counts.errors ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                      {step.counts.errors} errors
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="flex flex-col items-end gap-1.5">
              {step.actions.map((a) => {
                const isOk = step.status === 'ok';
                const cls =
                  'rounded-md px-2.5 py-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1 ' +
                  (isOk
                    ? step.kind === 'publish'
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                    : 'bg-sky-600 text-white hover:bg-sky-700');
                if (a.href) {
                  return (
                    <a key={a.id} href={a.href} className={cls} aria-label={a.label}>
                      {a.label}
                    </a>
                  );
                }
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={cls}
                    aria-label={a.label}
                    onClick={() => {
                      if (a.intent === 'publish') {
                        dispatchPublish();
                      } else {
                        dispatchAction({
                          intent: a.intent,
                          target: a.target,
                        });
                      }
                    }}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
