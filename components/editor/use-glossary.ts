'use client';

import { useCallback, useEffect, useState } from 'react';
import type { EditorGlossaryTerm } from '@/lib/editor-v2/glossary';

/** ED-13: the project's enabled glossary terms (for underlines and cell checks). */
export function useGlossary(projectId: string) {
  const [terms, setTerms] = useState<EditorGlossaryTerm[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ projectId, action: 'list_glossary' });
    fetch(`/api/intelligence?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { terms?: (EditorGlossaryTerm & { enabled?: boolean })[] } | null) => {
        if (alive && Array.isArray(d?.terms)) setTerms(d.terms.filter((t) => t.enabled !== false));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { terms, reload };
}
