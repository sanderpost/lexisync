// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationsCenter } from './operations-center';

const job = (over: Record<string, unknown> = {}) => ({
  id: 'j1',
  type: 'translate',
  status: 'running',
  trigger: 'manual',
  targetLanguages: ['nl'],
  itemCount: 4,
  doneCount: 1,
  startedAt: '2026-12-24T10:00:00.000Z',
  finishedAt: null,
  createdAt: '2026-12-24T10:00:00.000Z',
  projectId: 'p1',
  projectName: 'My App',
  ...over,
});

let jobs: unknown[] = [];
const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  jobs = [job()];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    // Fresh array each poll, like a real fetch response (same reference would bail out of setState).
    json: async () => ({ jobs: jobs.map((j) => ({ ...(j as object) })) }),
  }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount(mode?: 'fab' | 'bell') {
  const utils = render(
    <div>
      <button type="button" data-testid="outside">
        outside
      </button>
      {mode ? <OperationsCenter mode={mode} /> : <OperationsCenter />}
    </div>,
  );
  await act(async () => {});
  // firstLoadDone is a ref set in an effect; the next poll re-renders with it.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6_000);
  });
  return utils;
}

const classes = (el: Element) => el.className.split(/\s+/);

describe('OperationsCenter mode="bell" (UI-11)', () => {
  it('renders inline in the top bar (no fixed bottom-right wrapper, no pointer-events-none)', async () => {
    await mount('bell');
    const bell = screen.getByTestId('ops-bell');
    const root = bell.parentElement!;
    expect(classes(root)).toContain('relative');
    for (const cls of ['fixed', 'bottom-4', 'right-4', 'pointer-events-none']) {
      expect(classes(root)).not.toContain(cls);
    }
    expect(bell.tagName).toBe('BUTTON');
    expect(bell.getAttribute('type')).toBe('button');
    expect(bell.getAttribute('aria-expanded')).toBe('false');
    expect(bell.getAttribute('aria-haspopup')).toBeTruthy();
    expect(bell.textContent).toContain('1');
  });

  it('uses a Lucide activity icon instead of the bell emoji', async () => {
    await mount('bell');
    const bell = screen.getByTestId('ops-bell');
    expect(bell.textContent).not.toContain('🔔');
    const svg = bell.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg!.getAttribute('class')).toContain('lucide-activity');
    expect(svg!.getAttribute('width')).toBe('18');
  });

  it('opens a top-bar popover on click and closes it on a second click', async () => {
    await mount('bell');
    const bell = screen.getByTestId('ops-bell');
    await act(async () => {
      fireEvent.click(bell);
    });
    const drawer = screen.getByTestId('ops-drawer');
    for (const cls of ['z-50', 'sm:absolute', 'sm:right-0', 'sm:top-full', 'sm:mt-2']) {
      expect(classes(drawer)).toContain(cls);
    }
    expect(classes(drawer)).toContain('sm:w-[28rem]');
    expect(classes(drawer)).not.toContain('pointer-events-auto');
    expect(bell.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      fireEvent.click(bell);
    });
    expect(screen.queryByTestId('ops-drawer')).toBeNull();
  });

  it('closes with Escape (focus returns to the button) and on an outside click', async () => {
    await mount('bell');
    const bell = screen.getByTestId('ops-bell');
    await act(async () => {
      fireEvent.click(bell);
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('ops-drawer'), { key: 'Escape' });
    });
    expect(screen.queryByTestId('ops-drawer')).toBeNull();
    expect(document.activeElement).toBe(bell);

    await act(async () => {
      fireEvent.click(bell);
    });
    // A click inside the drawer keeps it open.
    await act(async () => {
      fireEvent.mouseDown(screen.getByTestId('ops-row'));
    });
    expect(screen.getByTestId('ops-drawer')).toBeTruthy();
    await act(async () => {
      fireEvent.mouseDown(screen.getByTestId('outside'));
    });
    expect(screen.queryByTestId('ops-drawer')).toBeNull();
  });

  it('stays hidden when there are no active jobs', async () => {
    jobs = [job({ status: 'completed', doneCount: 4 })];
    await mount('bell');
    expect(fetchMock).toHaveBeenCalled();
    expect(screen.queryByTestId('ops-bell')).toBeNull();
    expect(screen.queryByTestId('ops-drawer')).toBeNull();
  });

  it('renders nothing before the first poll returns jobs', async () => {
    jobs = [];
    await mount('bell');
    expect(screen.queryByTestId('ops-bell')).toBeNull();
  });
});

describe('OperationsCenter mode="fab" (default)', () => {
  it('keeps the fixed bottom-right wrapper and floating pill', async () => {
    await mount();
    const root = document.querySelector('[aria-live="polite"][role="region"]')!;
    expect(root).toBeTruthy();
    for (const cls of ['pointer-events-none', 'fixed', 'bottom-4', 'right-4']) {
      expect(classes(root)).toContain(cls);
    }
    const pill = root.querySelector('button')!;
    expect(pill.className).toContain('pointer-events-auto');
    await act(async () => {
      fireEvent.click(pill);
    });
    const drawer = screen.getByTestId('ops-drawer');
    expect(classes(drawer)).toContain('pointer-events-auto');
    expect(classes(drawer)).not.toContain('absolute');
  });
});

const DISMISSED_KEY = 'lexisync.ops.dismissed';

async function openBell() {
  await act(async () => {
    fireEvent.click(screen.getByTestId('ops-bell'));
  });
}

const rowFor = (id: string) =>
  screen.getAllByTestId('ops-row').find((r) => r.getAttribute('data-job-id') === id);

describe('OperationsCenter cancel across tabs (BUG-05)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('offers Cancel for an active job this tab did not start (no ownedJobIds gate)', async () => {
    jobs = [
      job({ id: 'q1', status: 'queued', type: 'bulk' }),
      job({ id: 'b1', status: 'blocked' }),
    ];
    await mount('bell');
    await openBell();
    for (const id of ['q1', 'b1']) {
      const row = rowFor(id)!;
      expect(row).toBeTruthy();
      expect(within(row).getByRole('button', { name: 'Annuleren' })).toBeTruthy();
      // No confusing dismiss "x" on active jobs: it would not cancel the job.
      expect(within(row).queryByRole('button', { name: 'Deze rij verbergen' })).toBeNull();
    }
    expect(screen.queryByText('Started elsewhere')).toBeNull();
    expect(screen.queryByText('Elders gestart')).toBeNull();
  });

  it('cancels a queued job started elsewhere via /api/intelligence cancel_job', async () => {
    jobs = [job({ id: 'q1', status: 'queued', projectId: 'p9' })];
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await mount('bell');
    await openBell();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Annuleren' }));
    });
    const post = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'POST',
    );
    expect(post).toBeTruthy();
    expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({
      projectId: 'p9',
      action: 'cancel_job',
      jobId: 'q1',
    });
    confirmSpy.mockRestore();
  });

  it('shows read-only instead of Cancel when the caller may not cancel jobs', async () => {
    jobs = [job({ id: 'q1', status: 'queued' })];
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jobs: jobs.map((j) => ({ ...(j as object) })), canCancelJobs: false }),
    }));
    await mount('bell');
    await openBell();
    expect(screen.queryByRole('button', { name: 'Annuleren' })).toBeNull();
    expect(screen.getByText('Alleen-lezen')).toBeTruthy();
  });

  it('gives the header close button a touch-sized target', async () => {
    await mount('bell');
    await openBell();
    const close = screen.getByRole('button', { name: 'Operatiecentrum sluiten' });
    expect(classes(close)).toContain('min-h-8');
    expect(classes(close)).toContain('min-w-8');
    await act(async () => {
      fireEvent.click(close);
    });
    expect(screen.queryByTestId('ops-drawer')).toBeNull();
  });
});

describe('OperationsCenter persistent dismiss (BUG-05)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const mixed = () => [
    job({ id: 'run1', status: 'running' }),
    job({ id: 'done1', status: 'completed', doneCount: 4 }),
    job({ id: 'fail1', status: 'failed' }),
  ];

  it('dismisses a finished row, stores it, and keeps it hidden after remount', async () => {
    jobs = mixed();
    const first = await mount('bell');
    await openBell();
    const done = rowFor('done1')!;
    const dismiss = within(done).getByRole('button', { name: 'Deze rij verbergen' });
    expect(classes(dismiss)).toContain('min-h-8');
    expect(classes(dismiss)).toContain('min-w-8');
    await act(async () => {
      fireEvent.click(dismiss);
    });
    expect(rowFor('done1')).toBeUndefined();
    expect(rowFor('fail1')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(DISMISSED_KEY)!)).toEqual(['done1']);

    // Close and reopen the drawer.
    await act(async () => {
      fireEvent.click(screen.getByTestId('ops-bell'));
    });
    await openBell();
    expect(rowFor('done1')).toBeUndefined();

    // Reload the page (fresh mount).
    first.unmount();
    await mount('bell');
    await openBell();
    expect(rowFor('done1')).toBeUndefined();
    expect(rowFor('fail1')).toBeTruthy();
    expect(rowFor('run1')).toBeTruthy();
  });

  it('prunes stored dismissals to ids still in the fetched list', async () => {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(['gone', 'fail1', 42]));
    jobs = mixed();
    await mount('bell');
    await openBell();
    expect(rowFor('fail1')).toBeUndefined();
    expect(rowFor('done1')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(DISMISSED_KEY)!)).toEqual(['fail1']);
  });

  it('ignores malformed stored dismissals', async () => {
    window.localStorage.setItem(DISMISSED_KEY, '{not json');
    jobs = mixed();
    await mount('bell');
    await openBell();
    expect(screen.getAllByTestId('ops-row')).toHaveLength(3);
  });
});

describe('OperationsCenter mobile popover and i18n (BUG-05)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('spans the viewport on mobile and anchors to the bell from sm up', async () => {
    await mount('bell');
    await openBell();
    const cls = classes(screen.getByTestId('ops-drawer'));
    for (const c of [
      'fixed',
      'inset-x-3',
      'top-16',
      'sm:absolute',
      'sm:inset-x-auto',
      'sm:right-0',
      'sm:top-full',
      'sm:mt-2',
      'sm:w-[28rem]',
    ]) {
      expect(cls).toContain(c);
    }
    expect(cls).not.toContain('absolute');
    expect(cls).not.toContain('right-0');
  });

  it('renders Dutch copy, statuses and job types when the UI is Dutch', async () => {
    jobs = [
      job({ id: 'q1', status: 'queued', type: 'bulk' }),
      job({ id: 'v1', status: 'completed', type: 'variant_generate' }),
    ];
    await mount('bell');
    await openBell();
    expect(screen.getByRole('heading', { name: 'Operatiecentrum' })).toBeTruthy();
    expect(screen.getByText('1 actief · 2 totaal in je organisatie')).toBeTruthy();
    expect(within(rowFor('q1')!).getByText('bulk')).toBeTruthy();
    expect(within(rowFor('q1')!).getByText('in wachtrij')).toBeTruthy();
    expect(within(rowFor('v1')!).getByText('varianten genereren')).toBeTruthy();
    expect(within(rowFor('v1')!).getByText('voltooid')).toBeTruthy();
    expect(screen.queryByText('Operations center')).toBeNull();
    expect(screen.queryByText('queued')).toBeNull();
  });

  it('renders English copy, statuses and job types when the UI is English', async () => {
    const i18n = (await import('i18next')).default;
    await i18n.changeLanguage('en');
    try {
      jobs = [
        job({ id: 'q1', status: 'queued', type: 'fill_missing' }),
        job({ id: 'c1', status: 'cancelled', type: 'custom_kind' }),
      ];
      await mount('bell');
      await openBell();
      expect(screen.getByRole('heading', { name: 'Operations center' })).toBeTruthy();
      expect(screen.getByText('1 active · 2 total across your organization')).toBeTruthy();
      expect(within(rowFor('q1')!).getByText('fill missing')).toBeTruthy();
      expect(within(rowFor('q1')!).getByText('queued')).toBeTruthy();
      expect(within(rowFor('q1')!).getByRole('button', { name: 'Cancel' })).toBeTruthy();
      // Unknown job types fall back to the raw type.
      expect(within(rowFor('c1')!).getByText('custom_kind')).toBeTruthy();
      expect(within(rowFor('c1')!).getByText('cancelled')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('nl');
    }
  });
});
