// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      authText('en', key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
    i18n: {
      language: 'en',
      exists: (key: string) => authText('en', key) !== key,
    },
  }),
}));

import { MembersPanel } from './members-panel';

const fetchMock = vi.fn();
const list = {
  me: { userId: 'me', role: 'owner' },
  canManage: true,
  smtp: false,
  limit: null,
  invitations: [],
  members: [
    {
      userId: 'me',
      name: 'Me',
      email: 'me@x.nl',
      role: 'owner',
      languages: [],
      lastActiveAt: null,
      totpEnabled: true,
    },
    {
      userId: 'other',
      name: 'Other',
      email: 'other@x.nl',
      role: 'translator',
      languages: ['nl'],
      lastActiveAt: null,
      totpEnabled: true,
    },
  ],
};

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (init?.method === 'POST' && String(url).endsWith('/totp')) {
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    return { ok: true, status: 200, json: async () => list };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('reset two-factor authentication from the members panel', () => {
  it('asks for confirmation and does not offer it on your own row', async () => {
    render(<MembersPanel />);
    await act(async () => {});
    const buttons = screen.getAllByTestId('member-totp-reset');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain('Other');
    fireEvent.click(buttons[0]);
    expect(screen.getByTestId('member-totp-reset-confirm')).toBeTruthy();
    const results = await axe.run(document.body, {
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(
      results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    await act(async () => {});
    const posted = fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST');
    expect(posted[0][0]).toBe('/api/org/members/other/totp');
  });
});
