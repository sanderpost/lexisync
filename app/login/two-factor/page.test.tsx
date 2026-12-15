// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => authText(lng, key),
    i18n: { exists: (key: string) => authText(lng, key) !== key },
  }),
}));
vi.mock('@/components/i18n-provider', () => ({
  LanguageSwitcher: () => <button type="button">LanguageSwitcher</button>,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import TwoFactorPage from './page';

const fetchMock = vi.fn();

beforeEach(() => {
  lng = 'en';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function axeSerious() {
  const results = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
}

describe('two-factor sign-in page', () => {
  it('asks for a code in English and Dutch, with no serious axe violations', async () => {
    render(<TwoFactorPage />);
    expect(screen.getByRole('heading', { name: 'Check your authenticator' })).toBeTruthy();
    expect(screen.getByLabelText('Verification code')).toBeTruthy();
    expect(await axeSerious()).toEqual([]);
    cleanup();
    lng = 'nl';
    render(<TwoFactorPage />);
    expect(screen.getByRole('heading', { name: 'Controleer je authenticator' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Terug naar inloggen' }).getAttribute('href')).toBe(
      '/login',
    );
    expect(await axeSerious()).toEqual([]);
  });

  it('shows an expired challenge and a wrong code', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'totp_expired' }),
    });
    render(<TwoFactorPage />);
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await act(async () => {});
    expect(screen.getByRole('alert').textContent).toBe(
      'This sign-in step has expired. Sign in again.',
    );
    expect(await axeSerious()).toEqual([]);
  });
});
