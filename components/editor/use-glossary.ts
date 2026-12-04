'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EditorGlossaryTerm } from '@/lib/editor-v2/glossary';

/** ED-13: the project's glossary; `terms` are the enabled ones (underlines, cell checks). */
export function useGlossary(projectId: string) {
  // All terms (also disabled: quick add warns before overwriting those too).
  const [all, setAll] = useState<(EditorGlossaryTerm & { enabled?: boolean })[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ projectId, action: 'list_glossary' });
    fetch(`/api/intelligence?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { terms?: (EditorGlossaryTerm & { enabled?: boolean })[] } | null) => {
        if (alive && Array.isArray(d?.terms)) setAll(d.terms);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const terms = useMemo(() => all.filter((t) => t.enabled !== false), [all]);
  return { terms, all, reload };
}
