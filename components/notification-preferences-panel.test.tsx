// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  preferenceMatrix,
} from '@/lib/notification-types';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      authText(lng, key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
  }),
}));

import { NotificationPreferencesPanel } from './notification-preferences-panel';

const fetchMock = vi.fn();
let smtp = true;
let putOk = true;

beforeEach(() => {
  lng = 'en';
  smtp = true;
  putOk = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
    if (init?.method === 'PUT') return { ok: putOk, json: async () => ({ ok: putOk }) };
    return {
      ok: true,
      json: async () => ({
        preferences: preferenceMatrix([{ type: 'mention', channel: 'email', enabled: false }]),
        smtp,
      }),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const box = (type: string, channel: string) =>
  screen.getByTestId('pref-' + type + '-' + channel) as HTMLInputElement;
const puts = () =>
  fetchMock.mock.calls
    .filter((c) => c[1]?.method === 'PUT')
    .map((c) => JSON.parse(c[1].body as string));
async function show() {
  render(<NotificationPreferencesPanel />);
  await act(async () => {});
}

describe('NotificationPreferencesPanel', () => {
  it('shows a labelled checkbox for every event type and channel, from the saved matrix', async () => {
    await show();
    expect(screen.getAllByTestId('pref-row')).toHaveLength(NOTIFICATION_TYPES.length);
    for (const type of NOTIFICATION_TYPES) {
      for (const channel of NOTIFICATION_CHANNELS) {
        expect(box(type, channel).checked).toBe(!(type === 'mention' && channel === 'email'));
      }
    }
    expect(box('mention', 'email').getAttribute('aria-label')).toBe('@mentions: Email');
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Event', 'In the app', 'Email']);
    expect(within(table).getByRole('rowheader', { name: 'Failed publishes' })).toBeTruthy();
    expect(screen.queryByTestId('notification-prefs-smtp-off')).toBeNull();
  });

  it('saves a change at once and says so', async () => {
    await show();
    await act(async () => {
      fireEvent.click(box('mention', 'email'));
    });
    expect(box('mention', 'email').checked).toBe(true);
    expect(puts()).toEqual([{ type: 'mention', channel: 'email', enabled: true }]);
    expect(screen.getByTestId('notification-prefs-feedback').textContent).toBe('Saved.');
    await act(async () => {
      fireEvent.click(box('job_done', 'in_app'));
    });
    expect(box('job_done', 'in_app').checked).toBe(false);
    expect(puts()[1]).toEqual({ type: 'job_done', channel: 'in_app', enabled: false });
  });

  it('rolls a change back when saving fails, and when the request throws', async () => {
    await show();
    putOk = false;
    await act(async () => {
      fireEvent.click(box('invite', 'email'));
    });
    expect(box('invite', 'email').checked).toBe(true);
    expect(screen.getByTestId('notification-prefs-feedback').textContent).toBe(
      'Could not save this change. Try again.',
    );
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    await act(async () => {
      fireEvent.click(box('invite', 'in_app'));
    });
    expect(box('invite', 'in_app').checked).toBe(true);
    expect(screen.getByTestId('notification-prefs-feedback').textContent).toContain(
      'Could not save',
    );
  });

  it('says when email is not set up', async () => {
    smtp = false;
    await show();
    expect(screen.getByTestId('notification-prefs-smtp-off').textContent).toContain(
      'Email is not set up',
    );
  });

  it('shows loading, then a load error', async () => {
    let resolve!: (v: unknown) => void;
    fetchMock.mockImplementation(() => new Promise((r) => (resolve = r)));
    render(<NotificationPreferencesPanel />);
    expect(screen.getAllByRole('status')[0].textContent).toContain('Loading your notification');
    await act(async () => resolve({ ok: false, status: 500, json: async () => ({}) }));
    expect(screen.getByRole('alert').textContent).toBe(
      'Could not load your notification settings.',
    );
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    await show();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('speaks Dutch', async () => {
    lng = 'nl';
    await show();
    expect(screen.getByRole('heading').textContent).toBe('Meldingen');
    expect(box('mention', 'email').getAttribute('aria-label')).toBe('@vermeldingen: E-mail');
  });

  it('has no axe violations', async () => {
    await show();
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id + ': ' + v.nodes[0]?.html.slice(0, 80))).toEqual([]);
  });
});
