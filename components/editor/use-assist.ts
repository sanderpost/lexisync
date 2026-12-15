'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Suggestion } from '@/lib/editor-v2/assist';
import type { EditorGlossaryTerm } from '@/lib/editor-v2/glossary';

export type AssistData = {
  keyId: string;
  lng: string;
  source: string;
  suggestions: Suggestion[];
  glossary: EditorGlossaryTerm[];
  fuzzyAvailable: boolean;
  /** ED-12: other keys with the same normalized source. */
  duplicates?: { keyId: string; identifier: string; namespace: string; value: string }[];
  /** ED-10: platform AI toggle (and a target language). */
  aiEnabled?: boolean;
};

export type AiError = 'disabled' | 'rate_limited' | 'failed';
type AiCell = {
  loading: boolean;
  error: AiError | null;
  suggestions: Omit<Suggestion, 'n'>[] | null;
};

/**
 * ED-10: single-key AI suggestion per cell, requested on demand (A / Mod+G
 * / button) and kept for the session. Nothing is written.
 */
export function useAiSuggestion(projectId: string, keyId: string | null, lng: string | null) {
  const [cells, setCells] = useState<Record<string, AiCell>>({});
  const id = keyId && lng ? `${keyId}:${lng}` : null;
  const request = useCallback(async (): Promise<Omit<Suggestion, 'n'>[] | AiError> => {
    const cell = id!;
    setCells((c) => ({ ...c, [cell]: { loading: true, error: null, suggestions: null } }));
    let result: Omit<Suggestion, 'n'>[] | AiError;
    try {
      const res = await fetch(`/api/projects/${projectId}/assist/ai`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keyId, lng }),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          suggestion?: Omit<Suggestion, 'n'>;
          suggestions?: Omit<Suggestion, 'n'>[];
        };
        result = Array.isArray(body.suggestions)
          ? body.suggestions
          : body.suggestion
            ? [body.suggestion]
            : [];
      } else
        result = res.status === 403 ? 'disabled' : res.status === 429 ? 'rate_limited' : 'failed';
    } catch {
      result = 'failed';
    }
    const r = result;
    setCells((c) => ({
      ...c,
      [cell]:
        typeof r === 'string'
          ? { loading: false, error: r, suggestions: null }
          : { loading: false, error: null, suggestions: r },
    }));
    return r;
  }, [id, keyId, lng, projectId]);
  const cur = id ? cells[id] : undefined;
  return {
    suggestions: cur?.suggestions ?? null,
    suggestion: cur?.suggestions?.[0] ?? null,
    loading: !!cur?.loading,
    error: cur?.error ?? null,
    request,
  };
}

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
