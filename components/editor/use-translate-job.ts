'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type JobProgress = { id: string; done: number; total: number; status: string };

const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'partial']);

/**
 * ED-11: drive an editor translate job segment by segment (no cron needed)
 * and report progress for the status bar. Cancel stops it server-side.
 */
export function useTranslateJob(
  projectId: string,
  onFinished: (status: string, done: number, total: number) => void,
) {
  const [job, setJob] = useState<JobProgress | null>(null);
  const alive = useRef(true);
  const finished = useRef(onFinished);
  finished.current = onFinished;
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const start = useCallback(
    async (id: string, total: number) => {
      setJob({ id, done: 0, total, status: 'running' });
      let status = 'running';
      let done = 0;
      for (let i = 0; i < 1000 && alive.current; i++) {
        const step = await fetch('/api/intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId, action: 'process_segment', jobId: id, drainLimit: 25 }),
        }).catch(() => null);
        const res = await fetch(
          `/api/intelligence?${new URLSearchParams({ projectId, action: 'get_job', id, itemLimit: '1' })}`,
        ).catch(() => null);
        const body = res?.ok
          ? ((await res.json()) as {
              job: { doneCount: number; itemCount: number; status: string };
            })
          : null;
        if (!alive.current) return;
        if (!step?.ok || !body) {
          status = 'failed';
          break;
        }
        status = body.job.status;
        done = body.job.doneCount;
        total = body.job.itemCount;
        setJob({ id, done, total, status });
        if (TERMINAL.has(status)) break;
      }
      if (!alive.current) return;
      setJob(null);
      finished.current(status, done, total);
    },
    [projectId],
  );

  const cancel = useCallback(async () => {
    if (!job) return;
    await fetch('/api/intelligence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, action: 'cancel_job', jobId: job.id }),
    }).catch(() => null);
  }, [job, projectId]);

  return { job, start, cancel };
}
