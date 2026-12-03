'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_VIEW,
  parseStoredView,
  parseViewParams,
  resolveView,
  viewStorageKey,
  writeViewParams,
  type ViewSettings,
} from '@/lib/editor-v2/view-settings';

function initialView(storageKey: string): ViewSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_VIEW };
  let stored = {};
  try {
    stored = parseStoredView(window.localStorage.getItem(storageKey));
  } catch {
    /* storage blocked */
  }
  return resolveView(stored, parseViewParams(new URLSearchParams(window.location.search)));
}

/**
 * View settings (ED-5): restored from URL > localStorage > defaults on load,
 * then persisted per user per project and mirrored into the URL.
 */
export function useViewSettings(projectId: string, userId?: string | null) {
  const storageKey = viewStorageKey(projectId, userId);
  const [view, setView] = useState<ViewSettings>(() => initialView(storageKey));

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(view));
    } catch {
      /* storage full or blocked */
    }
    const url = new URL(window.location.href);
    const next = writeViewParams(url.searchParams, view).toString();
    if (next !== url.searchParams.toString()) {
      url.search = next;
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, [storageKey, view]);

  const update = useCallback((patch: Partial<ViewSettings>) => {
    setView((prev) => ({ ...prev, ...patch }));
  }, []);

  return { view, setView, update };
}
