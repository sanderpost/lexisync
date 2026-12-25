// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';

const mockPush = vi.fn();
const mockRefresh = vi.fn();
let currentPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, onClick, ...rest }: any) => (
    <a href={href} onClick={onClick} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => (opts?.defaultValue ? opts.defaultValue : key),
  }),
}));
vi.mock('@/components/i18n-provider', () => ({
  LanguageSwitcher: () => (
    <select aria-label="Switch language" data-testid="mock-language-switcher" defaultValue="en">
      <option value="en">English</option>
      <option value="nl">Nederlands</option>
    </select>
  ),
}));
vi.mock('@/components/command-palette', () => ({
  CommandPalette: () => (
    <button type="button" data-testid="mock-command-palette">
      Search…
    </button>
  ),
}));
vi.mock('@/components/notification-bell', () => ({
  NotificationBell: () => <button type="button">Bell</button>,
}));
vi.mock('@/components/operations-center', () => ({
  OperationsCenter: () => <button type="button">Ops</button>,
}));

import { DashboardShell } from './dashboard-shell';
import { THEME_STORAGE_KEY } from '@/lib/theme';

beforeEach(() => {
  currentPathname = '/';
  mockPush.mockReset();
  mockRefresh.mockReset();
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/projects') {
        return new Response(
          JSON.stringify({
            orgSlug: 'veiligwerk',
            projects: [
              { id: 'p1', name: 'My App', orgSlug: 'veiligwerk' },
              { id: 'p2', name: 'Marketing Site', orgSlug: 'veiligwerk' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/auth/logout') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DashboardShell full-width top navbar (NAV-02)', () => {
  it('removes permanent left sidebar and mobile bottom nav, rendering full-width topbar and main content', () => {
    render(
      <DashboardShell orgName="VeiligWerk" orgSlug="veiligwerk" userName="Ada Lovelace">
        <div>CHILD_CONTENT</div>
      </DashboardShell>,
    );
    expect(screen.getByTestId('top-bar')).toBeTruthy();
    expect(screen.getByTestId('top-bar-logo').getAttribute('href')).toBe('/');
    expect(screen.getByText('CHILD_CONTENT')).toBeTruthy();
    expect(screen.queryByTestId('desktop-rail')).toBeNull();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    // Standalone language switcher is no longer in the top bar (moved to profile dropdown)
    expect(
      within(screen.getByTestId('top-bar')).queryByTestId('mock-language-switcher'),
    ).toBeNull();
  });

  it('shows Dashboard context on / and top-level page titles on other routes', () => {
    currentPathname = '/';
    const { rerender } = render(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('Dashboard');

    currentPathname = '/tasks';
    rerender(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('My tasks');

    currentPathname = '/settings';
    rerender(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('Settings');

    currentPathname = '/admin';
    rerender(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('Admin');

    currentPathname = '/profile';
    rerender(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('Profile');

    currentPathname = '/projects/new';
    rerender(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar-context').textContent).toBe('New project');
  });

  it('shows {org-slug} / {project-name} context on project pages', () => {
    currentPathname = '/projects/p1';
    render(
      <DashboardShell orgName="VeiligWerk" orgSlug="veiligwerk" projectId="p1" projectName="My App">
        {null}
      </DashboardShell>,
    );
    const ctx = screen.getByTestId('top-bar-context');
    expect(ctx.textContent).toContain('veiligwerk');
    expect(ctx.textContent).toContain('/');
    expect(ctx.textContent).toContain('My App');
    const links = ctx.querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe('/');
    expect(links[1].getAttribute('href')).toBe('/projects/p1');
  });

  it('renders Projects and Tasks quick icon buttons with tooltips and active state', () => {
    currentPathname = '/projects/p1/quality';
    render(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    const projectsLink = screen.getByTestId('topbar-projects-link');
    const tasksLink = screen.getByTestId('topbar-tasks-link');
    expect(projectsLink.getAttribute('href')).toBe('/');
    expect(projectsLink.getAttribute('aria-current')).toBe('page');
    expect(projectsLink.getAttribute('title')).toBe('Projects');
    expect(tasksLink.getAttribute('href')).toBe('/tasks');
    expect(tasksLink.getAttribute('aria-current')).toBeNull();
    expect(tasksLink.getAttribute('title')).toBe('My tasks');
  });

  it('renders commandPaletteSlot and readinessBadgeSlot when passed', () => {
    render(
      <DashboardShell
        orgName="VeiligWerk"
        commandPaletteSlot={<div>PALETTE_SLOT</div>}
        readinessBadgeSlot={<div>BADGE_SLOT</div>}
      >
        {null}
      </DashboardShell>,
    );
    expect(screen.getByTestId('command-palette-slot').textContent).toContain('PALETTE_SLOT');
    expect(screen.getByTestId('readiness-badge-slot').textContent).toContain('BADGE_SLOT');
  });
});

describe('DashboardShell hamburger slide-over drawer (NAV-02)', () => {
  it('opens drawer with primary nav, Docs new-tab link, searchable {org-slug}/{project-name} projects, and build version', async () => {
    render(
      <DashboardShell orgName="VeiligWerk" orgSlug="veiligwerk" appVersion="v2.0.0">
        {null}
      </DashboardShell>,
    );
    expect(screen.queryByTestId('nav-drawer')).toBeNull();

    const trigger = screen.getByTestId('nav-drawer-trigger');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const drawer = screen.getByTestId('nav-drawer');
    expect(within(drawer).getByTestId('drawer-nav-dashboard').getAttribute('href')).toBe('/');
    expect(within(drawer).getByTestId('drawer-nav-tasks').getAttribute('href')).toBe('/tasks');

    const docsLink = within(drawer).getByTestId('drawer-nav-docs');
    expect(docsLink.getAttribute('href')).toBe('https://lexisync.app/');
    expect(docsLink.getAttribute('target')).toBe('_blank');
    expect(docsLink.getAttribute('rel')).toBe('noopener noreferrer');

    expect(within(drawer).getByTestId('app-build-version').textContent).toBe('v2.0.0');

    // Projects fetched from /api/projects
    await waitFor(() => {
      expect(within(drawer).getByTestId('drawer-project-p1')).toBeTruthy();
    });
    expect(within(drawer).getByTestId('drawer-project-p1').textContent).toContain('veiligwerk/');
    expect(within(drawer).getByTestId('drawer-project-p1').textContent).toContain('My App');
    expect(within(drawer).getByTestId('drawer-project-p2').textContent).toContain('Marketing Site');

    // Filter projects via search input
    const search = within(drawer).getByTestId('drawer-project-search');
    fireEvent.change(search, { target: { value: 'marketing' } });
    expect(within(drawer).queryByTestId('drawer-project-p1')).toBeNull();
    expect(within(drawer).getByTestId('drawer-project-p2')).toBeTruthy();

    // Clicking a project closes the drawer
    fireEvent.click(within(drawer).getByTestId('drawer-project-p2'));
    expect(screen.queryByTestId('nav-drawer')).toBeNull();
  });

  it('closes drawer on Escape key and on backdrop click', () => {
    render(<DashboardShell orgName="VeiligWerk">{null}</DashboardShell>);
    fireEvent.click(screen.getByTestId('nav-drawer-trigger'));
    expect(screen.getByTestId('nav-drawer')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('nav-drawer')).toBeNull();

    fireEvent.click(screen.getByTestId('nav-drawer-trigger'));
    expect(screen.getByTestId('nav-drawer')).toBeTruthy();
    fireEvent.click(screen.getByTestId('nav-drawer-backdrop'));
    expect(screen.queryByTestId('nav-drawer')).toBeNull();
  });
});

describe('DashboardShell profile dropdown (NAV-02)', () => {
  it('shows user info, /profile link, Theme selector, Language selector, Org settings, Admin gating, Sign out, and build version', async () => {
    const { rerender } = render(
      <DashboardShell
        orgName="VeiligWerk"
        orgSlug="veiligwerk"
        userName="Ada Lovelace"
        userEmail="ada@veiligwerk.nl"
        isPlatformAdmin={false}
        appVersion="abc1234"
      >
        {null}
      </DashboardShell>,
    );

    const trigger = screen.getByTestId('profile-menu-trigger');
    expect(trigger.textContent).toContain('AL');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menu = screen.getByTestId('profile-menu');
    expect(within(menu).getByTestId('profile-menu-name').textContent).toBe('Ada Lovelace');
    expect(within(menu).getByTestId('profile-menu-email').textContent).toBe('ada@veiligwerk.nl');
    expect(within(menu).getByTestId('profile-menu-profile').getAttribute('href')).toBe('/profile');
    expect(within(menu).getByTestId('profile-menu-settings').getAttribute('href')).toBe(
      '/settings',
    );
    expect(within(menu).queryByTestId('profile-menu-admin')).toBeNull();
    expect(within(menu).getByTestId('profile-menu-language')).toBeTruthy();
    expect(within(menu).getByTestId('mock-language-switcher')).toBeTruthy();
    expect(within(menu).getByTestId('profile-build-version').textContent).toBe('abc1234');

    // Theme selector updates localStorage and <html>.dark
    fireEvent.click(within(menu).getByTestId('profile-theme-dark'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(within(menu).getByTestId('profile-theme-light'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // UI-12: accent swatches in the profile menu persist the accent and set data-accent
    for (const id of ['lavender', 'emerald', 'amber', 'blue', 'monochrome']) {
      expect(within(menu).getByTestId(`profile-menu-accent-${id}`)).toBeTruthy();
    }
    fireEvent.click(within(menu).getByTestId('profile-menu-accent-emerald'));
    expect(window.localStorage.getItem('lexisync.accent')).toBe('emerald');
    expect(document.documentElement.dataset.accent).toBe('emerald');
    expect(
      within(menu).getByTestId('profile-menu-accent-emerald').getAttribute('aria-checked'),
    ).toBe('true');

    // Admin link appears only for platform admins
    rerender(
      <DashboardShell
        orgName="VeiligWerk"
        orgSlug="veiligwerk"
        userName="Ada Lovelace"
        userEmail="ada@veiligwerk.nl"
        isPlatformAdmin
        appVersion="abc1234"
      >
        {null}
      </DashboardShell>,
    );
    expect(
      within(screen.getByTestId('profile-menu'))
        .getByTestId('profile-menu-admin')
        .getAttribute('href'),
    ).toBe('/admin');

    // Sign out posts to /api/auth/logout and redirects to /login
    fireEvent.click(within(screen.getByTestId('profile-menu')).getByTestId('profile-menu-signout'));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(mockPush).toHaveBeenCalledWith('/login');
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('closes profile dropdown on Escape and outside click', () => {
    render(
      <DashboardShell orgName="VeiligWerk" userName="Ada Lovelace">
        <div>OUTSIDE</div>
      </DashboardShell>,
    );
    fireEvent.click(screen.getByTestId('profile-menu-trigger'));
    expect(screen.getByTestId('profile-menu')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('profile-menu')).toBeNull();

    fireEvent.click(screen.getByTestId('profile-menu-trigger'));
    expect(screen.getByTestId('profile-menu')).toBeTruthy();
    fireEvent.mouseDown(screen.getByText('OUTSIDE'));
    expect(screen.queryByTestId('profile-menu')).toBeNull();
  });
});
