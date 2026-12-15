// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      authText(lng, key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
    i18n: { language: lng },
  }),
}));

import { NotificationTargetsPanel } from './notification-targets-panel';

const fetchMock = vi.fn();
type Reply = { status?: number; body?: unknown };
let replies: Record<string, Reply> = {};
let targets: any[] = [];

const TARGET = {
  id: 't1',
  type: 'slack',
  name: 'Localization',
  host: 'hooks.slack.com',
  enabled: true,
  events: ['review_queue', 'publish_failed'],
  lastDelivery: null,
};
const listing = () => ({
  targets,
  types: ['slack', 'teams'],
  events: ['review_queue', 'job_done', 'publish_failed'],
  defaultEvents: ['review_queue', 'publish_failed'],
  max: 10,
});

beforeEach(() => {
  lng = 'en';
  replies = {};
  targets = [{ ...TARGET }];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    const key = (init?.method || 'GET') + ' ' + url.replace('/api/org/notification-targets', '');
    const r = replies[key];
    if (r)
      return {
        ok: (r.status ?? 200) < 400,
        status: r.status ?? 200,
        json: async () => r.body ?? {},
      };
    if (key === 'GET ') return { ok: true, status: 200, json: async () => listing() };
    return { ok: true, status: 200, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<NotificationTargetsPanel />);
  await act(async () => {});
}
const calls = (method: string) =>
  fetchMock.mock.calls.filter((c) => (c[1]?.method || 'GET') === method);
const type = (testid: string, value: string) =>
  fireEvent.change(screen.getByTestId(testid), { target: { value } });
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe('NotificationTargetsPanel', () => {
  it('renders nothing for people who may not manage targets', async () => {
    replies['GET '] = { status: 403 };
    const { container } = render(<NotificationTargetsPanel />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
    cleanup();
    replies['GET '] = { status: 401 };
    const again = render(<NotificationTargetsPanel />);
    await act(async () => {});
    expect(again.container.innerHTML).toBe('');
  });

  it('says when loading fails', async () => {
    replies['GET '] = { status: 500 };
    await show();
    expect(screen.getByRole('alert').textContent).toBe('Could not load the connections.');
    cleanup();
    fetchMock.mockRejectedValue(new Error('offline'));
    await show();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('lists the channels with host, events and the last delivery, and never a URL', async () => {
    targets = [
      { ...TARGET, lastDelivery: { ok: true, error: null, at: '2026-12-15T10:00:00Z' } },
      {
        ...TARGET,
        id: 't2',
        type: 'teams',
        name: 'Teams',
        host: 'x.webhook.office.com',
        enabled: false,
        events: ['job_done'],
        lastDelivery: { ok: false, error: 'timeout', at: '2026-12-15T10:00:00Z' },
      },
      {
        ...TARGET,
        id: 't3',
        name: 'Odd',
        events: ['review_queue'],
        lastDelivery: { ok: false, error: 'weird', at: '2026-12-15T10:00:00Z' },
      },
    ];
    await show();
    const t1 = screen.getByTestId('target-t1').textContent!;
    expect(t1).toContain('Localization');
    expect(t1).toContain('Slack · Host: hooks.slack.com');
    expect(t1).toContain('Review queue over the limit, Failed publishes');
    expect(t1).toContain('Last message delivered');
    const t2 = screen.getByTestId('target-t2').textContent!;
    expect(t2).toContain('Microsoft Teams');
    expect(t2).toContain('Finished translate jobs');
    expect(t2).toContain('failed (no answer in time)');
    expect((screen.getByTestId('target-enabled-t2') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('target-t3').textContent).toContain('Something went wrong');
    expect(document.body.innerHTML).not.toMatch(/https:\/\/hooks\.slack\.com\/services\/\w+\/\w+/);
  });

  it('shows the empty state and the form', async () => {
    targets = [];
    await show();
    expect(screen.getByText('No channel is connected yet.')).toBeTruthy();
    expect((screen.getByTestId('target-submit') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('target-event-review_queue') as HTMLInputElement).checked).toBe(
      true,
    );
    expect((screen.getByTestId('target-event-job_done') as HTMLInputElement).checked).toBe(false);
  });

  it('adds a channel: the URL is a password field, sent once, and cleared afterwards', async () => {
    targets = [];
    await show();
    expect((screen.getByTestId('target-url') as HTMLInputElement).type).toBe('password');
    expect(screen.getByText(/hooks\.slack\.com\/services/)).toBeTruthy();
    type('target-name', 'Loc');
    type('target-url', 'https://hooks.slack.com/services/a/b/c');
    await click(screen.getByTestId('target-event-job_done'));
    await click(screen.getByTestId('target-event-review_queue'));
    expect((screen.getByTestId('target-submit') as HTMLButtonElement).disabled).toBe(false);
    await click(screen.getByTestId('target-submit'));
    const [url, init] = calls('POST')[0];
    expect(url).toBe('/api/org/notification-targets');
    expect(JSON.parse(init.body)).toEqual({
      type: 'slack',
      name: 'Loc',
      url: 'https://hooks.slack.com/services/a/b/c',
      events: ['publish_failed', 'job_done'],
    });
    expect(screen.getByRole('status').textContent).toBe('Connected.');
    expect((screen.getByTestId('target-url') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('target-name') as HTMLInputElement).value).toBe('');
  });

  it('switches the help text for Teams', async () => {
    await show();
    fireEvent.change(screen.getByTestId('target-type'), { target: { value: 'teams' } });
    expect(screen.getByText(/Workflows webhook/)).toBeTruthy();
    fireEvent.change(screen.getByTestId('target-type'), { target: { value: 'slack' } });
    expect(screen.getByText(/Create an incoming webhook in Slack/)).toBeTruthy();
  });

  it('explains a refusal, and unknown codes generically', async () => {
    await show();
    type('target-name', 'Loc');
    type('target-url', 'https://evil.example/x');
    replies['POST '] = { status: 400, body: { error: 'host_not_allowed' } };
    await click(screen.getByTestId('target-submit'));
    expect(screen.getByRole('alert').textContent).toContain('This host is not allowed');
    replies['POST '] = { status: 500, body: { error: 'boom' } };
    await click(screen.getByTestId('target-submit'));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.');
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) => {
      if (init?.method === 'POST') throw new Error('offline');
      return { ok: true, status: 200, json: async () => listing() };
    });
    await click(screen.getByTestId('target-submit'));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.');
  });

  it('enables and disables, and reloads', async () => {
    await show();
    await click(screen.getByTestId('target-enabled-t1'));
    const [url, init] = calls('PATCH')[0];
    expect(url).toBe('/api/org/notification-targets/t1');
    expect(JSON.parse(init.body)).toEqual({ enabled: false });
    replies['PATCH /t1'] = { status: 404, body: { error: 'not_found' } };
    await click(screen.getByTestId('target-enabled-t1'));
    expect(screen.getByRole('alert').textContent).toBe('This connection no longer exists.');
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) => {
      if (init?.method === 'PATCH') throw new Error('offline');
      return { ok: true, status: 200, json: async () => listing() };
    });
    await click(screen.getByTestId('target-enabled-t1'));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.');
  });

  it('sends a test message and reports the result', async () => {
    await show();
    replies['POST /t1/test'] = { body: { ok: true } };
    await click(screen.getByTestId('target-test-t1'));
    expect(screen.getByRole('status').textContent).toBe('Test message sent.');
    replies['POST /t1/test'] = { body: { ok: false, error: 'blocked_address' } };
    await click(screen.getByTestId('target-test-t1'));
    expect(screen.getByRole('alert').textContent).toBe(
      'The test message failed: the address is not allowed',
    );
    replies['POST /t1/test'] = { status: 429, body: { error: 'rate_limited' } };
    await click(screen.getByTestId('target-test-t1'));
    expect(screen.getByRole('alert').textContent).toBe('Too many attempts. Try again later.');
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.endsWith('/test')) throw new Error('offline');
      return { ok: true, status: 200, json: async () => listing() };
    });
    await click(screen.getByTestId('target-test-t1'));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.');
  });

  it('removes only after a confirmation, which can be cancelled', async () => {
    await show();
    await click(screen.getByTestId('target-remove-t1'));
    expect(screen.getByRole('alert').textContent).toContain('Remove Localization?');
    await click(screen.getByText('Cancel'));
    expect(calls('DELETE')).toHaveLength(0);
    await click(screen.getByTestId('target-remove-t1'));
    await click(screen.getByTestId('target-remove-yes-t1'));
    expect(calls('DELETE')[0][0]).toBe('/api/org/notification-targets/t1');
    expect(screen.getByRole('status').textContent).toBe('Removed.');
    await click(screen.getByTestId('target-remove-t1'));
    replies['DELETE /t1'] = { status: 404, body: { error: 'not_found' } };
    await click(screen.getByTestId('target-remove-yes-t1'));
    expect(screen.getByRole('alert').textContent).toBe('This connection no longer exists.');
    await click(screen.getByTestId('target-remove-t1'));
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) => {
      if (init?.method === 'DELETE') throw new Error('offline');
      return { ok: true, status: 200, json: async () => listing() };
    });
    await click(screen.getByTestId('target-remove-yes-t1'));
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.');
  });

  it('stops adding at the limit', async () => {
    targets = Array.from({ length: 10 }, (_, i) => ({ ...TARGET, id: 'x' + i }));
    await show();
    type('target-name', 'Loc');
    type('target-url', 'https://hooks.slack.com/services/a/b/c');
    expect((screen.getByTestId('target-submit') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('The limit of 10 connections is reached.')).toBeTruthy();
  });

  it('ignores a second submit while connecting, and requires an event', async () => {
    await show();
    type('target-name', 'Loc');
    type('target-url', 'https://hooks.slack.com/services/a/b/c');
    await click(screen.getByTestId('target-event-review_queue'));
    await click(screen.getByTestId('target-event-publish_failed'));
    expect((screen.getByTestId('target-submit') as HTMLButtonElement).disabled).toBe(true);
    await click(screen.getByTestId('target-event-publish_failed'));
    let release: (v: unknown) => void = () => {};
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === 'POST'
        ? new Promise((r) => (release = r))
        : { ok: true, status: 200, json: async () => listing() },
    );
    const form = screen.getByTestId('target-submit').closest('form')!;
    await act(async () => {
      fireEvent.submit(form);
    });
    await act(async () => {
      fireEvent.submit(form);
    });
    expect(calls('POST')).toHaveLength(1);
    await act(async () => release({ ok: true, status: 201, json: async () => ({}) }));
  });

  it('is in Dutch too', async () => {
    lng = 'nl';
    await show();
    expect(screen.getByText('Slack en Teams')).toBeTruthy();
    expect(screen.getByTestId('target-t1').textContent).toContain('Reviewwachtrij boven de limiet');
    expect(screen.getByTestId('target-submit').textContent).toBe('Koppelen');
  });

  it('has no axe violations', async () => {
    await show();
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id + ': ' + v.nodes[0]?.html.slice(0, 80))).toEqual([]);
  });
});
