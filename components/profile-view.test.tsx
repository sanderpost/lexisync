// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { en } from '@/lib/auth-i18n/en';

const push = vi.fn();
const refresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
}));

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

import { ProfileView } from './profile-view';

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

describe('ProfileView', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    push.mockReset();
    refresh.mockReset();
    mockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders user name, email, workspace, and role', () => {
    render(<ProfileView name="Ada Lovelace" email="ada@acme.test" orgName="Acme" role="owner" />);
    expect(screen.getByTestId('profile-name').textContent).toBe('Ada Lovelace');
    expect(screen.getByTestId('profile-email').textContent).toBe('ada@acme.test');
    expect(screen.getByTestId('profile-workspace').textContent).toBe('Acme');
    expect(screen.getByTestId('profile-role').textContent).toBe('Owner');
  });

  it('switches theme, persists in localStorage, and toggles .dark on html', () => {
    render(<ProfileView name="Ada" email="ada@acme.test" orgName="Acme" role="admin" />);
    fireEvent.click(screen.getByTestId('theme-option-dark'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByTestId('theme-option-dark').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByTestId('theme-option-light'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(screen.getByTestId('theme-option-light').getAttribute('aria-checked')).toBe('true');
  });

  it('signs out and navigates to /login', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));
    render(<ProfileView name="Ada" email="ada@acme.test" orgName="Acme" role="viewer" />);
    fireEvent.click(screen.getByTestId('profile-sign-out'));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' }),
    );
    expect(push).toHaveBeenCalledWith('/login');
    expect(refresh).toHaveBeenCalled();
  });
});
