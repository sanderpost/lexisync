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

const pricingState = { enabled: false };
vi.mock('@/lib/features', () => ({
  usePricingEnabled: () => pricingState.enabled,
}));

vi.mock('@/components/i18n-provider', () => ({
  LanguageSwitcher: () => <button type="button">LanguageSwitcher</button>,
}));

import { DashboardShell } from './dashboard-shell';

afterEach(() => {
  cleanup();
  pricingState.enabled = false;
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('DashboardShell', () => {
  it('renders collapsed rail by default and expands on hover', () => {
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const rail = screen.getByTestId('desktop-rail');
    expect(rail.getAttribute('data-expanded')).toBe('false');
    fireEvent.mouseEnter(rail);
    expect(rail.getAttribute('data-expanded')).toBe('true');
    fireEvent.mouseLeave(rail);
    expect(rail.getAttribute('data-expanded')).toBe('false');
  });

  it('stays expanded when pinned even after mouse leave', () => {
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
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
        plan="Free"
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
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    expect(screen.getByTestId('top-bar')).toBeTruthy();
    expect(screen.getByTestId('mobile-bottom-nav')).toBeTruthy();
  });

  it('mobile bottom nav contains first nav items + More', () => {
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const nav = screen.getByTestId('mobile-bottom-nav');
    // default pricing disabled, not admin: Projects, API keys, Docs => 3 links + More
    const links = nav.querySelectorAll('a');
    expect(links.length).toBe(3);
    expect(nav.textContent).toContain('More');
  });

  it('includes expected routes (no route breakage)', () => {
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/dashboard');
    expect(hrefs).toContain('/dashboard/settings');
    expect(hrefs).toContain('/docs');
  });

  it('shows billing in bottom nav when pricing enabled', () => {
    pricingState.enabled = true;
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const nav = screen.getByTestId('mobile-bottom-nav');
    const links = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toContain('/dashboard/billing');
    // first 4 => 4 links + More button
    expect(nav.querySelectorAll('a').length).toBe(4);
  });

  it('renders children in main', () => {
    render(
      <DashboardShell orgName="Acme" plan="Free">
        <div>CHILD_CONTENT</div>
      </DashboardShell>,
    );
    expect(screen.getByText('CHILD_CONTENT')).toBeTruthy();
  });
});

describe('DashboardShell pin persistence', () => {
  it('restores pinned state from localStorage across remount', () => {
    const { unmount } = render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    const scope = within(screen.getByTestId('desktop-rail'));
    fireEvent.click(scope.getByLabelText(/pin sidebar/i));
    unmount();
    render(
      <DashboardShell orgName="Acme" plan="Free">
        {null}
      </DashboardShell>,
    );
    expect(screen.getByTestId('desktop-rail').getAttribute('data-expanded')).toBe('true');
  });
});
