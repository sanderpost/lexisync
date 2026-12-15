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

import { TotpPanel } from './totp-panel';

const fetchMock = vi.fn();
let enabled = false;
let postStatus = 200;
let postBody: Record<string, unknown> = {};

beforeEach(() => {
  lng = 'en';
  enabled = false;
  postStatus = 200;
  postBody = {};
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
    if (init?.method === 'POST') {
      return { ok: postStatus === 200, status: postStatus, json: async () => postBody };
    }
    return { ok: true, status: 200, json: async () => ({ enabled }) };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<TotpPanel />);
  await act(async () => {});
}

async function axeSerious() {
  const results = await axe.run(document.body);
  return results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
}

describe('TotpPanel', () => {
  it('offers setup when two-factor is off, in English and Dutch', async () => {
    await show();
    expect(screen.getByRole('heading', { name: 'Two-factor authentication' })).toBeTruthy();
    expect(screen.getByTestId('totp-start').textContent).toBe('Set up two-factor authentication');
    expect(await axeSerious()).toEqual([]);
    cleanup();
    lng = 'nl';
    await show();
    expect(screen.getByRole('heading', { name: 'Tweestapsverificatie' })).toBeTruthy();
    expect(screen.getByTestId('totp-start').textContent).toBe('Tweestapsverificatie instellen');
  });

  it('shows a QR code and the secret, then ten recovery codes once', async () => {
    postBody = { secret: 'SECRETVALUE', qrSvg: '<svg></svg>', otpauth: 'otpauth://totp/x' };
    await show();
    fireEvent.click(screen.getByTestId('totp-start'));
    await act(async () => {});
    expect(screen.getByTestId('totp-secret').textContent).toBe('SECRETVALUE');
    expect(screen.getByTestId('totp-qr').getAttribute('alt')).toBe(
      'QR code for the authenticator app',
    );
    expect(await axeSerious()).toEqual([]);

    const codes = Array.from({ length: 10 }, (_, i) => `CODE${i}-XXXXX`);
    postBody = { recoveryCodes: codes };
    fireEvent.submit(screen.getByTestId('totp-qr').closest('form')!);
    await act(async () => {});
    expect(screen.getAllByTestId('totp-recovery-code')).toHaveLength(10);
    expect(screen.getByText('Save your recovery codes')).toBeTruthy();
    expect(await axeSerious()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'I have saved these codes' }));
    expect(screen.queryByTestId('totp-recovery')).toBeNull();
    expect(screen.getByText('Two-factor authentication is on.')).toBeTruthy();
  });

  it('turns two-factor off with a code and reports a bad code', async () => {
    enabled = true;
    await show();
    expect(await axeSerious()).toEqual([]);
    postStatus = 400;
    postBody = { error: 'invalid_code' };
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off two-factor authentication' }));
    await act(async () => {});
    expect(screen.getByRole('alert').textContent).toBe('That code is not valid.');

    postStatus = 429;
    postBody = { error: 'rate_limited' };
    fireEvent.click(screen.getByRole('button', { name: 'Turn off two-factor authentication' }));
    await act(async () => {});
    expect(screen.getByRole('alert').textContent).toBe('Too many attempts. Try again later.');

    postStatus = 200;
    postBody = { ok: true };
    fireEvent.click(screen.getByRole('button', { name: 'Turn off two-factor authentication' }));
    await act(async () => {});
    expect(screen.getByText('Two-factor authentication is off.')).toBeTruthy();
  });

  it('says when the settings could not be loaded, and when setup is cancelled', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await show();
    expect(screen.getByRole('alert').textContent).toBe('Could not load two-factor settings.');

    cleanup();
    fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
      if (init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            secret: 'SECRETVALUE',
            qrSvg: '<svg></svg>',
            otpauth: 'otpauth://x',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ enabled: false }) };
    });
    await show();
    fireEvent.click(screen.getByTestId('totp-start'));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('totp-qr')).toBeNull();
    expect(screen.getByTestId('totp-start')).toBeTruthy();
  });
});
