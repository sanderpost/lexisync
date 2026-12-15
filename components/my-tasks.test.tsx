// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flattenCopy } from '@/lib/editor-v2/test/locale-diff';
import { en } from '@/lib/editor-v2/i18n/en';
import { nl } from '@/lib/editor-v2/i18n/nl';

const i18n = vi.hoisted(() => ({ lng: 'en' as 'en' | 'nl' }));
const copy = { en: flattenCopy(en), nl: flattenCopy(nl) };

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/editor/use-editor-t', () => ({
  useEditorT: () => (key: string, vars?: Record<string, unknown>) =>
    (copy[i18n.lng][key] || key).replace(/\{\{(\w+)\}\}/g, (_m: string, k: string) =>
      String(vars?.[k] ?? ''),
    ),
  useEditorLocale: () => i18n.lng,
}));

import { MyTasks } from './my-tasks';

const task = {
  id: 't1',
  projectId: 'p1',
  projectName: 'App',
  type: 'translate',
  languageCode: 'nl',
  assigneeEmail: 'ann@x.nl',
  status: 'open',
  deadline: '2020-01-02T00:00:00.000Z',
  progress: { done: 1, total: 4, percent: 25 },
};

beforeEach(() => {
  i18n.lng = 'en';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ tasks: [task], manage: true }),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('My tasks (P2-12)', () => {
  it('shows the task, its progress and an editor link, in English and Dutch', async () => {
    const { unmount } = render(<MyTasks />);
    expect(await screen.findByTestId('task-row')).toBeTruthy();
    expect(screen.getByText('App')).toBeTruthy();
    expect(screen.getByText('Translate')).toBeTruthy();
    expect(screen.getByText(/Overdue/)).toBeTruthy();
    expect(screen.getByText('25% · 1 of 4')).toBeTruthy();
    expect(screen.getByText('Assigned to ann@x.nl')).toBeTruthy();
    expect(screen.getByTestId('task-open').getAttribute('href')).toBe('/projects/p1?task=t1');
    const meter = screen.getByRole('meter');
    expect(meter.getAttribute('aria-valuenow')).toBe('25');

    unmount();
    i18n.lng = 'nl';
    render(<MyTasks />);
    expect(await screen.findByText('Mijn taken')).toBeTruthy();
    expect(screen.getByText('Vertalen')).toBeTruthy();
    expect(screen.getByText('25% · 1 van 4')).toBeTruthy();
    expect(screen.getByText(/Te laat/)).toBeTruthy();
  });

  it('says when there is nothing, and when loading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ tasks: [], manage: false }) })),
    );
    const { unmount } = render(<MyTasks />);
    expect(await screen.findByText('No tasks.')).toBeTruthy();
    expect(screen.getByText(/assigned to you/)).toBeTruthy();
    unmount();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    );
    render(<MyTasks />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('has no serious or critical axe violations', async () => {
    const { container } = render(<MyTasks />);
    await screen.findByTestId('task-row');
    const results = await axe.run(container);
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => v.id)).toEqual([]);
  });

  it('reloads when the filter changes', async () => {
    render(<MyTasks />);
    await screen.findByTestId('task-row');
    fireEvent.click(screen.getByRole('button', { name: 'Closed' }));
    await waitFor(() => {
      const urls = (fetch as unknown as { mock: { calls: string[][] } }).mock.calls.map(
        (c) => c[0],
      );
      expect(urls.some((u) => String(u).includes('status=closed'))).toBe(true);
    });
  });
});
