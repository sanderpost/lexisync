'use client';

import { useEffect, useState } from 'react';
import type { Suggestion } from '@/lib/editor-v2/assist';
import type { EditorGlossaryTerm } from '@/lib/editor-v2/glossary';

export type AssistData = {
  keyId: string;
  lng: string;
  source: string;
  suggestions: Suggestion[];
  glossary: EditorGlossaryTerm[];
  fuzzyAvailable: boolean;
};

/**
 * ED-9: Assist suggestions for the active (key, language), fetched when the
 * active cell changes (short debounce) and cached per cell for the session.
 */
export function useAssist(projectId: string, keyId: string | null, lng: string | null) {
  const [cache] = useState(() => new Map<string, AssistData>());
  const [data, setData] = useState<AssistData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const id = keyId && lng ? `${keyId}:${lng}` : null;

  useEffect(() => {
    setError(false);
    if (!id) {
      setData(null);
      return;
    }
    const hit = cache.get(id);
    if (hit) {
      setData(hit);
      return;
    }
    setData(null);
    let alive = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({ keyId: keyId!, lng: lng! });
      fetch(`/api/projects/${projectId}/assist?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((body: AssistData) => {
          if (!Array.isArray(body?.suggestions)) throw new Error('bad body');
          cache.set(id, body);
          if (alive) setData(body);
        })
        .catch(() => {
          if (alive) setError(true);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [cache, id, keyId, lng, projectId]);

  return { data: data && `${data.keyId}:${data.lng}` === id ? data : null, loading, error };
}
