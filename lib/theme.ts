export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_STORAGE_KEY = 'lexisync.theme';
export const THEME_CHANGE_EVENT = 'lexisync:theme-change';

export function normalizeTheme(value: unknown): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

export function resolveIsDark(pref: ThemePreference, systemDark: boolean): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return systemDark;
}

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyTheme(pref: ThemePreference): boolean {
  const isDark = resolveIsDark(pref, getSystemPrefersDark());
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.dataset.theme = pref;
  }
  return isDark;
}

export function setThemePreference(pref: ThemePreference): boolean {
  const normalized = normalizeTheme(pref);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      /* ignore storage errors (private mode / quota) */
    }
  }
  const isDark = applyTheme(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: normalized }));
  }
  return isDark;
}

/**
 * Inline no-flash theme initializer placed in <head> (with the per-request CSP nonce).
 * Keeps logic identical to normalizeTheme + resolveIsDark + applyTheme.
 */
export const THEME_INIT_SCRIPT =
  "(function(){try{var k='" +
  THEME_STORAGE_KEY +
  "';var v=localStorage.getItem(k);var p=v==='light'||v==='dark'||v==='system'?v:'system';var d=p==='dark'||(p==='system'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.dataset.theme=p;}catch(e){}})();";

/* UI-12: selectable accent colors */

export type AccentPreference = 'lavender' | 'emerald' | 'amber' | 'blue' | 'monochrome';

export const ACCENT_IDS: readonly AccentPreference[] = [
  'lavender',
  'emerald',
  'amber',
  'blue',
  'monochrome',
];
export const DEFAULT_ACCENT: AccentPreference = 'lavender';
export const ACCENT_STORAGE_KEY = 'lexisync.accent';
export const ACCENT_CHANGE_EVENT = 'lexisync:accent-change';

export function normalizeAccent(value: unknown): AccentPreference {
  return ACCENT_IDS.includes(value as AccentPreference)
    ? (value as AccentPreference)
    : DEFAULT_ACCENT;
}

export function readAccentPreference(): AccentPreference {
  if (typeof window === 'undefined') return DEFAULT_ACCENT;
  try {
    return normalizeAccent(window.localStorage.getItem(ACCENT_STORAGE_KEY));
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function applyAccent(accent: AccentPreference): AccentPreference {
  const normalized = normalizeAccent(accent);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.accent = normalized;
  }
  return normalized;
}

export function setAccentPreference(accent: AccentPreference): AccentPreference {
  const normalized = normalizeAccent(accent);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, normalized);
    } catch {
      /* ignore storage errors (private mode / quota) */
    }
  }
  applyAccent(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ACCENT_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

/**
 * Inline no-flash accent initializer, appended to the theme init script in <head>.
 * Keeps logic identical to normalizeAccent + applyAccent.
 */
export const ACCENT_INIT_SCRIPT =
  "(function(){try{var a=localStorage.getItem('" +
  ACCENT_STORAGE_KEY +
  "');var ok=a==='lavender'||a==='emerald'||a==='amber'||a==='blue'||a==='monochrome';document.documentElement.dataset.accent=ok?a:'lavender';}catch(e){document.documentElement.dataset.accent='lavender';}})();";
