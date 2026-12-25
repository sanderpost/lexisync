// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('next/link', () => ({
  default: ({ href, children, onClick, ...rest }: any) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));
let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: lng },
    t: (key: string, opts?: Record<string, unknown>) =>
      authText(lng, key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
  }),
}));

import { NotificationBell } from './notification-bell';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'n1',
  type: 'job_done',
  title: 'Translation job finished in Web',
  body: 'The translation job in Web finished: 8 of 10 items translated.',
  url: '/projects/p1',
  readAt: null,
  createdAt: '2026-12-15T10:00:00.000Z',
  ...over,
});

let payload: { items: unknown[]; unread: number } = { items: [], unread: 0 };
const fetchMock = vi.fn();

beforeEach(() => {
  lng = 'en';
  payload = {
    items: [item(), item({ id: 'n2', readAt: '2026-12-15T11:00:00.000Z', url: null })],
    unread: 1,
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (init?.method === 'POST') return { ok: true, json: async () => ({ ok: true }) };
    return { ok: true, status: 200, json: async () => payload };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const btn = () => screen.getByTestId('notification-bell-button');
const posts = () =>
  fetchMock.mock.calls
    .filter((c) => c[1]?.method === 'POST')
    .map((c) => JSON.parse(c[1].body as string));

async function open() {
  render(<NotificationBell />);
  await act(async () => {});
  await act(async () => {
    fireEvent.click(btn());
  });
}

describe('NotificationBell', () => {
  it('shows the unread count in the button name, and no badge when everything is read', async () => {
    render(<NotificationBell />);
    await act(async () => {});
    expect(btn().getAttribute('aria-label')).toBe('Notifications, 1 unread');
    expect(screen.getByTestId('notification-count').textContent).toBe('1');
    cleanup();
    payload = { items: [], unread: 0 };
    render(<NotificationBell />);
    await act(async () => {});
    expect(btn().getAttribute('aria-label')).toBe('Notifications');
    expect(screen.queryByTestId('notification-count')).toBeNull();
    cleanup();
    payload = { items: [], unread: 150 };
    render(<NotificationBell />);
    await act(async () => {});
    expect(screen.getByTestId('notification-count').textContent).toBe('99+');
  });

  it('opens a labelled panel with the list; unread items are announced', async () => {
    await open();
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    expect(btn().getAttribute('aria-controls')).toBe('notification-panel');
    const panel = screen.getByRole('region', { name: 'Notifications' });
    const rows = within(panel).getAllByTestId('notification-item');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Unread: ');
    expect(rows[0].textContent).toContain('Translation job finished in Web');
    expect(rows[1].textContent).not.toContain('Unread');
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBe('/projects/p1');
    expect(rows[1].querySelector('a')).toBeNull();
  });

  it('shows the empty and error states', async () => {
    payload = { items: [], unread: 0 };
    await open();
    expect(screen.getByTestId('notification-empty').textContent).toBe('No notifications yet.');
    cleanup();
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await open();
    expect(screen.getByRole('alert').textContent).toBe('Could not load the notifications.');
    cleanup();
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    await open();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows the loading state until the first answer', async () => {
    let resolve!: (v: unknown) => void;
    fetchMock.mockImplementation(() => new Promise((r) => (resolve = r)));
    render(<NotificationBell />);
    await act(async () => {
      fireEvent.click(btn());
    });
    expect(screen.getByRole('status').textContent).toBe('Loading notifications…');
    await act(async () => resolve({ ok: true, json: async () => payload }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('marks one notification read when its link is followed, and closes', async () => {
    await open();
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('notification-item')[0].querySelector('a')!);
    });
    expect(posts()).toEqual([{ action: 'read', ids: ['n1'] }]);
    expect(screen.queryByTestId('notification-panel')).toBeNull();
    expect(btn().getAttribute('aria-label')).toBe('Notifications');
  });

  it('marks a notification without a link read by clicking it; read ones are left alone', async () => {
    payload = {
      items: [
        item({ url: null }),
        item({ id: 'n2', url: null, readAt: '2026-12-15T11:00:00.000Z' }),
      ],
      unread: 1,
    };
    await open();
    const rows = screen.getAllByTestId('notification-item');
    await act(async () => {
      fireEvent.click(rows[1].querySelector('button')!);
    });
    expect(posts()).toEqual([]);
    await act(async () => {
      fireEvent.click(rows[0].querySelector('button')!);
    });
    expect(posts()).toEqual([{ action: 'read', ids: ['n1'] }]);
    expect(screen.getByTestId('notification-panel')).toBeTruthy();
  });

  it('ignores a link that is not a same-origin path', async () => {
    payload = { items: [item({ url: '//evil.example' })], unread: 1 };
    await open();
    expect(screen.getByTestId('notification-item').querySelector('a')).toBeNull();
  });

  it('marks all read, and the button is disabled when nothing is unread', async () => {
    await open();
    const all = screen.getByTestId('notification-mark-all') as HTMLButtonElement;
    expect(all.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(all);
    });
    expect(posts()).toEqual([{ action: 'read_all' }]);
    expect(all.disabled).toBe(true);
    expect(screen.queryByTestId('notification-count')).toBeNull();
  });

  it('survives a failing mark-read request', async () => {
    await open();
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('notification-mark-all'));
    });
    expect(screen.getByTestId('notification-panel')).toBeTruthy();
  });

  it('closes with Escape (focus returns to the button) and on an outside click', async () => {
    await open();
    const panel = screen.getByTestId('notification-panel');
    await act(async () => {
      fireEvent.keyDown(panel, { key: 'Escape' });
    });
    expect(screen.queryByTestId('notification-panel')).toBeNull();
    expect(document.activeElement).toBe(btn());
    fireEvent.keyDown(btn(), { key: 'Escape' }); // closed: nothing happens
    await act(async () => {
      fireEvent.click(btn());
    });
    await act(async () => {
      fireEvent.mouseDown(within(screen.getByTestId('notification-panel')).getByRole('heading'));
    });
    expect(screen.getByTestId('notification-panel')).toBeTruthy();
    await act(async () => {
      fireEvent.mouseDown(document.body);
    });
    expect(screen.queryByTestId('notification-panel')).toBeNull();
  });

  it('toggles with the button and reloads when it opens', async () => {
    await open();
    const loads = fetchMock.mock.calls.length;
    await act(async () => {
      fireEvent.click(btn());
    });
    expect(screen.queryByTestId('notification-panel')).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(loads);
    await act(async () => {
      fireEvent.click(btn());
    });
    expect(fetchMock.mock.calls.length).toBe(loads + 1);
  });

  it('polls once a minute while the tab is visible, not while hidden', async () => {
    vi.useFakeTimers();
    render(<NotificationBell />);
    await act(async () => {});
    const n = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock.mock.calls.length).toBe(n + 1);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock.mock.calls.length).toBe(n + 1);
  });

  it('speaks Dutch', async () => {
    lng = 'nl';
    await open();
    expect(btn().getAttribute('aria-label')).toBe('Meldingen, 1 ongelezen');
    expect(screen.getByTestId('notification-mark-all').textContent).toBe(
      'Alles als gelezen markeren',
    );
  });

  it('has no axe violations, closed or open', async () => {
    render(<NotificationBell />);
    await act(async () => {});
    const run = async () => {
      const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
      return r.violations.map((v) => v.id + ': ' + v.nodes[0]?.html.slice(0, 80));
    };
    expect(await run()).toEqual([]);
    await act(async () => {
      fireEvent.click(btn());
    });
    expect(await run()).toEqual([]);
  });

  it('BUG-04: formats timestamps in the active UI locale (nl vs en)', async () => {
    const iso = '2026-12-15T10:00:00.000Z';
    lng = 'nl';
    await open();
    const nl = screen.getAllByTestId('notification-item')[0].querySelector('time')!;
    expect(nl.textContent).toBe(new Date(iso).toLocaleString('nl'));
    expect(nl.textContent).not.toBe(new Date(iso).toLocaleString('en-US'));
    cleanup();
    lng = 'en';
    await open();
    const en = screen.getAllByTestId('notification-item')[0].querySelector('time')!;
    expect(en.textContent).toBe(new Date(iso).toLocaleString('en'));
  });
});

describe('NotificationBell mobile popover (BUG-05)', () => {
  it('spans the viewport on mobile and anchors to the bell from sm up', async () => {
    lng = 'en';
    render(<NotificationBell />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByTestId('notification-bell-button'));
    });
    const cls = screen.getByTestId('notification-panel').className.split(/\s+/);
    for (const c of [
      'fixed',
      'inset-x-3',
      'top-16',
      'sm:absolute',
      'sm:inset-x-auto',
      'sm:right-0',
      'sm:top-full',
      'sm:mt-2',
      'sm:w-80',
    ]) {
      expect(cls).toContain(c);
    }
    expect(cls).not.toContain('absolute');
    expect(cls).not.toContain('right-0');
  });
});
