// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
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
    t: (key: string, opts?: { defaultValue?: string } & Record<string, unknown>) => {
      if (opts && typeof opts.defaultValue === 'string') {
        // interpolate {{plan}} style
        return opts.defaultValue.replace(/\{\{(\w+)\}\}/g, (_m, k) =>
          opts[k] != null ? String(opts[k]) : '',
        );
      }
      return key;
    },
  }),
}));

vi.mock('@/components/i18n-provider', () => ({
  LanguageSwitcher: () => <button type="button">LanguageSwitcher</button>,
}));

import { DashboardShell } from './dashboard-shell';

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('DashboardShell', () => {
  it('renders collapsed rail by default and expands on hover', () => {
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const rail = screen.getByTestId('desktop-rail');
    expect(rail.getAttribute('data-expanded')).toBe('false');
    fireEvent.mouseEnter(rail);
    expect(rail.getAttribute('data-expanded')).toBe('true');
    fireEvent.mouseLeave(rail);
    expect(rail.getAttribute('data-expanded')).toBe('false');
  });

  it('stays expanded when pinned even after mouse leave', () => {
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const rail = screen.getByTestId('desktop-rail');
    const railScope = within(screen.getByTestId('desktop-rail'));
    const pinBtn = railScope.getByLabelText(/pin sidebar/i);
    fireEvent.click(pinBtn);
    expect(rail.getAttribute('data-expanded')).toBe('true');
    fireEvent.mouseLeave(rail);
    expect(rail.getAttribute('data-expanded')).toBe('true');
    // aria-pressed reflects pinned
    expect(pinBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('renders command palette and readiness badge slots', () => {
    render(
      <DashboardShell
        orgName="Acme"

        commandPaletteSlot={<span>PALETTE</span>}
        readinessBadgeSlot={<span>READY</span>}
      >
        {null}
      </DashboardShell>,
    );
    expect(screen.getByTestId('command-palette-slot').textContent).toContain('PALETTE');
    expect(screen.getByTestId('readiness-badge-slot').textContent).toContain('READY');
  });

  it('renders top bar and mobile bottom nav', () => {
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    expect(screen.getByTestId('top-bar')).toBeTruthy();
    expect(screen.getByTestId('mobile-bottom-nav')).toBeTruthy();
  });

  it('mobile bottom nav contains first nav items + More', () => {
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const nav = screen.getByTestId('mobile-bottom-nav');
    // not admin: Projects, My tasks, Settings, Docs => 4 links + More
    const links = nav.querySelectorAll('a');
    expect(links.length).toBe(4);
    expect(nav.textContent).toContain('More');
  });

  it('includes expected routes (no route breakage)', () => {
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/');
    expect(hrefs).toContain('/tasks');
    expect(hrefs).toContain('/settings');
    expect(hrefs).toContain('https://lexisync.app/');
  });

  it('renders children in main', () => {
    render(
      <DashboardShell orgName="Acme">
        <div>CHILD_CONTENT</div>
      </DashboardShell>,
    );
    expect(screen.getByText('CHILD_CONTENT')).toBeTruthy();
  });
});

describe('DashboardShell pin persistence', () => {
  it('restores pinned state from localStorage across remount', () => {
    const { unmount } = render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const scope = within(screen.getByTestId('desktop-rail'));
    fireEvent.click(scope.getByLabelText(/pin sidebar/i));
    unmount();
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    expect(screen.getByTestId('desktop-rail').getAttribute('data-expanded')).toBe('true');
  });
});

describe('DashboardShell profile link and build version', () => {
  it('links the signed-in user block to /profile and shows build version instead of Sign out', () => {
    render(
      <DashboardShell orgName="Acme" userName="Ada Lovelace" appVersion="v2.0.0">
        {null}
      </DashboardShell>,
    );
    const rail = screen.getByTestId('desktop-rail');
    const collapsedProfile = within(rail).getByTestId('nav-profile');
    expect(collapsedProfile.getAttribute('href')).toBe('/profile');
    expect(within(rail).getByTestId('app-build-version').textContent).toBe('v2.0.0');
    expect(within(rail).queryByText(/sign out/i)).toBeNull();

    fireEvent.mouseEnter(rail);
    const expandedProfile = within(rail).getByTestId('nav-profile');
    expect(expandedProfile.getAttribute('href')).toBe('/profile');
    expect(expandedProfile.textContent).toContain('Ada Lovelace');
    expect(within(rail).getByTestId('app-build-version').textContent).toBe('v2.0.0');
  });
});
