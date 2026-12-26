// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { pushMock, navState } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  navState: { path: '/projects/p1/translations' },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navState.path,
  useRouter: () => ({ push: pushMock }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { ProjectReleaseSwitcher, RELEASE_CHANGE_EVENT } from './project-layout-chrome';

const RELEASES = [
  { id: 'r1', name: '1.0', status: 'frozen', keyCount: 4, pinCount: 8 },
  { id: 'r2', name: '2.0', status: 'open', keyCount: 6, pinCount: 0 },
];

beforeEach(() => {
  pushMock.mockReset();
  navState.path = '/projects/p1/translations';
  window.history.replaceState(null, '', '/projects/p1/translations');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ releases: RELEASES }), { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ProjectReleaseSwitcher (UX-04)', () => {
  it('shows Working copy by default, opens menu, and closes on Escape / outside click', async () => {
    render(<ProjectReleaseSwitcher projectId="p1" />);
    const trigger = screen.getByTestId('release-switcher-trigger');
    expect(trigger.textContent).toContain('Werk-kopie');

    fireEvent.click(trigger);
    await screen.findByTestId('release-switcher-menu');
    expect(await screen.findByTestId('release-switcher-item-1.0')).toBeTruthy();
    expect(screen.getByTestId('release-switcher-item-2.0')).toBeTruthy();
    expect(screen.getByTestId('release-switcher-manage').getAttribute('href')).toBe(
      '/projects/p1/releases',
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('release-switcher-menu')).toBeNull();

    fireEvent.click(trigger);
    await screen.findByTestId('release-switcher-menu');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('release-switcher-menu')).toBeNull();
  });

  it('navigates to frozen/open release and clears back to Working copy', async () => {
    const events: string[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent).detail.release);
    window.addEventListener(RELEASE_CHANGE_EVENT, listener);

    render(<ProjectReleaseSwitcher projectId="p1" initialReleases={RELEASES} />);
    fireEvent.click(screen.getByTestId('release-switcher-trigger'));
    fireEvent.click(screen.getByTestId('release-switcher-item-1.0'));

    expect(pushMock).toHaveBeenCalledWith('/projects/p1/translations?release=1.0');
    expect(screen.getByTestId('release-switcher-trigger').textContent).toContain('1.0');
    expect(screen.getByTestId('release-switcher-trigger').textContent).toContain('bevroren');

    window.history.replaceState(null, '', '/projects/p1/translations?release=1.0&status=draft');
    fireEvent.click(screen.getByTestId('release-switcher-trigger'));
    fireEvent.click(screen.getByTestId('release-switcher-working-copy'));

    expect(pushMock).toHaveBeenCalledWith('/projects/p1/translations?status=draft');
    expect(screen.getByTestId('release-switcher-trigger').textContent).toContain('Werk-kopie');
    expect(events).toEqual(['1.0', '']);

    window.removeEventListener(RELEASE_CHANGE_EVENT, listener);
  });

  it('shows empty state when project has no releases yet', async () => {
    render(<ProjectReleaseSwitcher projectId="p1" initialReleases={[]} />);
    fireEvent.click(screen.getByTestId('release-switcher-trigger'));
    await waitFor(() => {
      expect(screen.getByTestId('release-switcher-menu').textContent).toContain(
        'Nog geen source releases',
      );
    });
  });
});
