'use client';

import { useEffect } from 'react';
import { THEME_STORAGE_KEY, applyTheme, readThemePreference } from '@/lib/theme';

/**
 * Keeps the .dark class on <html> synced when the user selects system
 * and their OS color scheme changes, or when the preference changes in another tab.
 */
export function ThemeSync() {
  useEffect(() => {
    applyTheme(readThemePreference());

    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const onMediaChange = () => {
      if (readThemePreference() === 'system') {
        applyTheme('system');
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) {
        applyTheme(readThemePreference());
      }
    };

    mq?.addEventListener('change', onMediaChange);
    window.addEventListener('storage', onStorage);
    return () => {
      mq?.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return null;
}
