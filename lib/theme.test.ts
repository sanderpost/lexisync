// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCENT_CHANGE_EVENT,
  ACCENT_IDS,
  ACCENT_INIT_SCRIPT,
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  applyAccent,
  normalizeAccent,
  readAccentPreference,
  setAccentPreference,
  type AccentPreference,
  applyTheme,
  normalizeTheme,
  readThemePreference,
  resolveIsDark,
  setThemePreference,
} from './theme';

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('theme helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    delete document.documentElement.dataset.theme;
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes invalid values to system', () => {
    expect(normalizeTheme('light')).toBe('light');
    expect(normalizeTheme('dark')).toBe('dark');
    expect(normalizeTheme('system')).toBe('system');
    expect(normalizeTheme('sepia')).toBe('system');
    expect(normalizeTheme(null)).toBe('system');
  });

  it('resolves dark mode according to preference and system setting', () => {
    expect(resolveIsDark('dark', false)).toBe(true);
    expect(resolveIsDark('light', true)).toBe(false);
    expect(resolveIsDark('system', true)).toBe(true);
    expect(resolveIsDark('system', false)).toBe(false);
  });

  it('persists preference and toggles .dark on html', () => {
    setThemePreference('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');

    setThemePreference('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('light');

    mockMatchMedia(true);
    setThemePreference('system');
    expect(readThemePreference()).toBe('system');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('no-flash init script applies stored preference and system dark mode before hydration', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('light');

    window.localStorage.removeItem(THEME_STORAGE_KEY);
    mockMatchMedia(true);
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('system');

    applyTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('accent helpers (UI-12)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.accent;
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes unknown, missing, and invalid accents to lavender', () => {
    expect(ACCENT_IDS).toEqual(['lavender', 'emerald', 'amber', 'blue', 'monochrome']);
    expect(DEFAULT_ACCENT).toBe('lavender');
    expect(ACCENT_STORAGE_KEY).toBe('lexisync.accent');
    for (const id of ACCENT_IDS) expect(normalizeAccent(id)).toBe(id);
    expect(normalizeAccent('sepia')).toBe('lavender');
    expect(normalizeAccent(null)).toBe('lavender');
    expect(normalizeAccent(undefined)).toBe('lavender');
    expect(normalizeAccent(3)).toBe('lavender');
  });

  it('reads the stored accent and falls back to lavender when missing or invalid', () => {
    expect(readAccentPreference()).toBe('lavender');
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'emerald');
    expect(readAccentPreference()).toBe('emerald');
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'neon');
    expect(readAccentPreference()).toBe('lavender');
  });

  it('falls back to lavender when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readAccentPreference()).toBe('lavender');
  });

  it('persists the accent, sets data-accent on html, and notifies listeners', () => {
    const listener = vi.fn();
    window.addEventListener(ACCENT_CHANGE_EVENT, listener);
    expect(setAccentPreference('amber')).toBe('amber');
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('amber');
    expect(document.documentElement.dataset.accent).toBe('amber');
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toBe('amber');

    expect(setAccentPreference('bogus' as AccentPreference)).toBe('lavender');
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');
    expect(document.documentElement.dataset.accent).toBe('lavender');
    window.removeEventListener(ACCENT_CHANGE_EVENT, listener);
  });

  it('still applies the accent when localStorage cannot be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(setAccentPreference('blue')).toBe('blue');
    expect(document.documentElement.dataset.accent).toBe('blue');
    expect(applyAccent('monochrome')).toBe('monochrome');
    expect(document.documentElement.dataset.accent).toBe('monochrome');
  });

  it('pre-hydration script sets data-accent from storage before hydration (default lavender)', () => {
    const script = THEME_INIT_SCRIPT + ACCENT_INIT_SCRIPT;
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'monochrome');
    new Function(script)();
    expect(document.documentElement.dataset.accent).toBe('monochrome');

    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'blue');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    new Function(script)();
    expect(document.documentElement.dataset.accent).toBe('blue');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'chartreuse');
    new Function(script)();
    expect(document.documentElement.dataset.accent).toBe('lavender');

    window.localStorage.removeItem(ACCENT_STORAGE_KEY);
    new Function(script)();
    expect(document.documentElement.dataset.accent).toBe('lavender');

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    delete document.documentElement.dataset.accent;
    new Function(ACCENT_INIT_SCRIPT)();
    expect(document.documentElement.dataset.accent).toBe('lavender');
  });

  it('root layout inlines the accent init script next to the theme init script', () => {
    const layout = readFileSync(join(process.cwd(), 'app/layout.tsx'), 'utf8');
    expect(layout).toContain('THEME_INIT_SCRIPT + ACCENT_INIT_SCRIPT');
    expect(ACCENT_INIT_SCRIPT).toContain(ACCENT_STORAGE_KEY);
  });
});
