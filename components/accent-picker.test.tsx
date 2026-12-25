// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { ACCENT_IDS, ACCENT_STORAGE_KEY } from '@/lib/theme';
import { en } from '@/lib/auth-i18n/en';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => {
      const value = key
        .split('.')
        .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
      if (typeof value === 'string') return value;
      return opts?.defaultValue ?? key;
    },
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AccentPicker } from './accent-picker';
import { ProfileView } from './profile-view';

describe('AccentPicker (UI-12)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.accent;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders all five accent swatches with accessible labels and lavender active by default', () => {
    render(<AccentPicker />);
    const group = screen.getByRole('radiogroup', { name: 'Accent color' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(5);
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Lavender',
      'Emerald',
      'Amber',
      'Blue',
      'Monochrome',
    ]);
    expect(screen.getByTestId('accent-option-lavender').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('accent-option-lavender').tabIndex).toBe(0);
    expect(screen.getByTestId('accent-option-blue').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('accent-option-blue').tabIndex).toBe(-1);
  });

  it('switches accent on click and persists it in localStorage and on <html>', () => {
    render(<AccentPicker />);
    fireEvent.click(screen.getByTestId('accent-option-emerald'));
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('emerald');
    expect(document.documentElement.dataset.accent).toBe('emerald');
    expect(screen.getByTestId('accent-option-emerald').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('accent-option-lavender').getAttribute('aria-checked')).toBe('false');
  });

  it('restores a stored accent and ignores invalid stored values', () => {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'amber');
    const { unmount } = render(<AccentPicker />);
    expect(screen.getByTestId('accent-option-amber').getAttribute('aria-checked')).toBe('true');
    unmount();
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'plaid');
    render(<AccentPicker />);
    expect(screen.getByTestId('accent-option-lavender').getAttribute('aria-checked')).toBe('true');
  });

  it('supports arrow, Home, and End keys and ignores other keys', () => {
    render(<AccentPicker />);
    const lavender = screen.getByTestId('accent-option-lavender');
    fireEvent.keyDown(lavender, { key: 'ArrowRight' });
    expect(screen.getByTestId('accent-option-emerald').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(screen.getByTestId('accent-option-emerald'));

    fireEvent.keyDown(screen.getByTestId('accent-option-emerald'), { key: 'ArrowDown' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('amber');

    fireEvent.keyDown(screen.getByTestId('accent-option-amber'), { key: 'ArrowLeft' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('emerald');

    fireEvent.keyDown(screen.getByTestId('accent-option-emerald'), { key: 'ArrowUp' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');

    // Wraps from the first to the last option.
    fireEvent.keyDown(lavender, { key: 'ArrowLeft' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('monochrome');
    fireEvent.keyDown(screen.getByTestId('accent-option-monochrome'), { key: 'ArrowRight' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');

    fireEvent.keyDown(lavender, { key: 'End' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('monochrome');
    fireEvent.keyDown(screen.getByTestId('accent-option-monochrome'), { key: 'Home' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');

    fireEvent.keyDown(lavender, { key: 'a' });
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');
  });

  it('syncs when the accent changes elsewhere (custom event or other tab)', () => {
    render(<AccentPicker testIdPrefix="menu-accent" />);
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'blue');
    fireEvent(window, new StorageEvent('storage', { key: ACCENT_STORAGE_KEY }));
    expect(screen.getByTestId('menu-accent-blue').getAttribute('aria-checked')).toBe('true');

    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'emerald');
    fireEvent(window, new StorageEvent('storage', { key: null }));
    expect(screen.getByTestId('menu-accent-emerald').getAttribute('aria-checked')).toBe('true');

    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'amber');
    fireEvent(window, new StorageEvent('storage', { key: 'unrelated' }));
    expect(screen.getByTestId('menu-accent-emerald').getAttribute('aria-checked')).toBe('true');
  });

  it('is available on the Profile appearance card', () => {
    render(<ProfileView name="Ada" email="ada@acme.test" orgName="Acme" role="owner" />);
    for (const id of ACCENT_IDS) {
      expect(screen.getByTestId(`accent-option-${id}`)).toBeTruthy();
    }
    fireEvent.click(screen.getByTestId('accent-option-monochrome'));
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('monochrome');
    expect(document.documentElement.dataset.accent).toBe('monochrome');
  });
});
