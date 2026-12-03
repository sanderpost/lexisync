'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  layoutStorageKey,
  parseLayout,
  serializeLayout,
  type PaneLayout,
} from '@/lib/editor-v2/layout';

function read(key: string): PaneLayout {
  try {
    return parseLayout(window.localStorage.getItem(key));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

/** Pane widths + collapsed state, persisted per user in localStorage (ED-1). */
export function usePaneLayout(userId?: string | null) {
  const key = layoutStorageKey(userId);
  const [layout, setLayout] = useState<PaneLayout>(() =>
    typeof window === 'undefined' ? { ...DEFAULT_LAYOUT } : read(key),
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(key, serializeLayout(layout));
    } catch {
      /* storage full or blocked: layout just won't persist */
    }
  }, [key, layout]);

  const update = useCallback((patch: Partial<PaneLayout>) => {
    setLayout((prev) => ({ ...prev, ...patch }));
  }, []);

  return { layout, update };
}
