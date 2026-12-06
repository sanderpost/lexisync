'use client';

import { useCallback, useEffect, useState } from 'react';
import type { KeyHistory } from '@/lib/editor-v2/history';

/**
 * ED-16: revision history of one key (all languages) from GET /api/history,
 * fetched when the key changes while `enabled` (History tab or a stale row).
 */
export function useKeyHistory(projectId: string, keyId: string | null, enabled: boolean) {
  const [data, setData] = useState<(KeyHistory & { keyId: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const want = enabled && keyId ? keyId : null;

  useEffect(() => {
    if (!want) return;
    let live = true;
    setLoading(true);
    setError(false);
    const qs = new URLSearchParams({ projectId, keyId: want });
    fetch(`/api/history?${qs}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as KeyHistory;
        if (live) setData({ ...body, keyId: want });
      })
      .catch(() => live && setError(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [projectId, want, tick]);

  return { data: data && data.keyId === keyId ? data : null, loading, error, reload };
}
