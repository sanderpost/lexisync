// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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
    for (const cls of ['absolute', 'right-0', 'top-full', 'z-50', 'mt-2']) {
      expect(classes(drawer)).toContain(cls);
    }
    expect(drawer.className).toContain('w-[min(28rem,calc(100vw-1.5rem))]');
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
