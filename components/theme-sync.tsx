'use client';

import { useEffect } from 'react';
import {
  ACCENT_STORAGE_KEY,
  THEME_STORAGE_KEY,
  applyAccent,
  applyTheme,
  readAccentPreference,
  readThemePreference,
} from '@/lib/theme';

/**
 * Keeps the .dark class and data-accent on <html> synced when the user selects system
 * and their OS color scheme changes, or when the preference changes in another tab.
 */
export function ThemeSync() {
  useEffect(() => {
    applyTheme(readThemePreference());
    applyAccent(readAccentPreference());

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
      if (e.key === null || e.key === ACCENT_STORAGE_KEY) {
        applyAccent(readAccentPreference());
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
