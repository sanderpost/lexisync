'use client';

import { useEffect, useState } from 'react';
import type { EditorFlag, EditorStatus } from '@/lib/editor-v2/status-filter';

export type StatusCounts = {
  totalKeys: number;
  language: string;
  statuses: Record<EditorStatus, number>;
  flags: Record<EditorFlag, number>;
  progress: Record<string, { translated: number; reviewed: number; toReview?: number }>;
  /** ED-14: progress denominator (a plural group counts once). */
  units?: number;
  /** ED-P1: project-wide values a publish writes vs drafts it leaves out. */
  publish?: { published: number; draft: number; approved?: number };
};

/** ED-6 sidebar counts and progress chips from /api/catalog/status. */
export function useStatusCounts(
  projectId: string,
  language: string,
  namespace: string,
  refresh: number,
): StatusCounts | null {
  const [counts, setCounts] = useState<StatusCounts | null>(null);
  useEffect(() => {
    if (!language) return;
    let alive = true;
    const params = new URLSearchParams({ projectId, language });
    if (namespace) params.set('namespace', namespace);
    fetch(`/api/catalog/status?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: StatusCounts | null) => {
        if (alive && body?.statuses && body.progress) setCounts(body);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId, language, namespace, refresh]);
  return counts;
}
