// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ pathname: '/projects/p1/quality', lng: 'nl' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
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
    t: (key: string, o?: { defaultValue?: string }) => o?.defaultValue ?? key,
    i18n: { language: nav.lng },
  }),
}));
vi.mock('@/components/i18n-provider', () => ({ LanguageSwitcher: () => null }));
vi.mock('@/components/command-palette', () => ({ CommandPalette: () => null }));
vi.mock('@/components/operations-center', () => ({ OperationsCenter: () => null }));

import { ProjectNavTree } from './project-nav-tree';
import { DashboardShell } from './dashboard-shell';

const projects = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `App ${String(i + 1).padStart(2, '0')}`,
  }));

let list = projects(3);
beforeEach(() => {
  nav.pathname = '/projects/p1/quality';
  nav.lng = 'nl';
  list = projects(3);
  window.localStorage.clear();
  // v1 unless a test turns Editor v2 on (the default since the flip).
  process.env.NEXT_PUBLIC_EDITOR_V2 = '0';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ projects: list }), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_EDITOR_V2;
});

const toggleOf = (name: string) => screen.getByRole('button', { name: `Onderdelen van ${name}` });

describe('ProjectNavTree (ED-24)', () => {
  it('expands the current project and marks the current route (NL labels)', async () => {
    render(<ProjectNavTree pathname="/projects/p1/quality" />);
    await screen.findByText('App 01');
    expect(toggleOf('App 01').getAttribute('aria-expanded')).toBe('true');
    expect(toggleOf('App 02').getAttribute('aria-expanded')).toBe('false');
    const group = document.getElementById(toggleOf('App 01').getAttribute('aria-controls')!)!;
    const links = within(group).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Vertalingen', '/projects/p1'],
      ['Kwaliteit', '/projects/p1/quality'],
      ['Intelligence', '/projects/p1/intelligence'],
      ['Releases', '/projects/p1/releases'],
      ['CDN & audit', '/projects/p1/cdn'],
    ]);
    expect(links[1].getAttribute('aria-current')).toBe('page');
    expect(links.filter((l) => l.getAttribute('aria-current'))).toHaveLength(1);
    expect(screen.queryByTestId('project-nav-filter')).toBeNull();
    expect(screen.queryByTestId('project-nav-all')).toBeNull();
  });

  it('uses English labels for an English UI', async () => {
    nav.lng = 'en';
    render(<ProjectNavTree pathname="/projects/p2" />);
    await screen.findByText('App 02');
    const t = screen.getByRole('button', { name: 'Sections of App 02' });
    expect(t.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('nav-route-p2-translations').textContent).toBe('Translations');
    expect(screen.getByTestId('nav-route-p2-translations').getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('is keyboard operable: arrows move focus, Right opens, Left closes', async () => {
    render(<ProjectNavTree pathname="/settings" />);
    await screen.findByText('App 01');
    const t1 = toggleOf('App 01');
    expect(t1.getAttribute('aria-expanded')).toBe('false');
    t1.focus();
    fireEvent.keyDown(t1, { key: 'ArrowRight' });
    expect(t1.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(t1, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('App 01');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    const route = screen.getByTestId('nav-route-p1-translations');
    expect(document.activeElement).toBe(route);
    fireEvent.keyDown(route, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(t1);
    fireEvent.keyDown(t1, { key: 'ArrowLeft' });
    expect(t1.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(t1, { key: 'End' });
    expect(document.activeElement?.textContent).toBe('App 03');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(t1);
    fireEvent.keyDown(t1, { key: 'x' });
    expect(document.activeElement).toBe(t1);
    fireEvent.click(t1);
    expect(t1.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(t1, { key: 'ArrowRight' });
    expect(t1.getAttribute('aria-expanded')).toBe('true');
  });

  it('large project counts: first 8 + current, filter box and "Alle projecten"', async () => {
    list = projects(20);
    render(<ProjectNavTree pathname="/projects/p15/cdn" />);
    await screen.findByText('App 01');
    expect(screen.getAllByRole('button', { name: /^Onderdelen van/ })).toHaveLength(9);
    expect(screen.getByText('App 15')).toBeTruthy();
    expect(screen.getByTestId('nav-route-p15-cdn').getAttribute('aria-current')).toBe('page');
    const all = screen.getByTestId('project-nav-all');
    expect(all.getAttribute('href')).toBe('/');
    expect(all.textContent).toBe('Alle projecten (20)');
    const filter = screen.getByTestId('project-nav-filter');
    fireEvent.keyDown(filter, { key: 'ArrowDown' });
    fireEvent.change(filter, { target: { value: 'app 2' } });
    expect(
      screen
        .getAllByRole('button', { name: /^Onderdelen van/ })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Onderdelen van App 20']);
    fireEvent.change(filter, { target: { value: 'zzz' } });
    expect(screen.getByText('Geen projecten')).toBeTruthy();
  });

  it('expands a project you navigate into; survives a failed fetch', async () => {
    const { rerender } = render(<ProjectNavTree pathname="/projects/p1" />);
    await screen.findByText('App 02');
    rerender(<ProjectNavTree pathname="/projects/p2/releases" />);
    expect(toggleOf('App 02').getAttribute('aria-expanded')).toBe('true');
    expect(toggleOf('App 01').getAttribute('aria-expanded')).toBe('true');
    cleanup();
    (fetch as any).mockImplementation(async () => new Response('{}', { status: 500 }));
    render(<ProjectNavTree pathname="/" />);
    expect(await screen.findByText('Geen projecten')).toBeTruthy();
    cleanup();
    (fetch as any).mockImplementation(async () => {
      throw new Error('offline');
    });
    render(<ProjectNavTree pathname="/" />);
    expect(await screen.findByText('Geen projecten')).toBeTruthy();
  });
});

describe('DashboardShell sidebar (ED-24)', () => {
  it('Projects is active on /projects/* (also with Editor v2 off)', () => {
    nav.pathname = '/projects/p1/cdn';
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const links = screen.getAllByTestId('nav-/');
    expect(links[0].getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByTestId('nav-/settings')[0].getAttribute('aria-current')).toBeNull();
    expect(screen.queryByTestId('project-nav-tree')).toBeNull();
    expect(screen.queryByTestId('nav-projects-toggle')).toBeNull();
  });

  it('with Editor v2: expanded rail lists projects under Projects; collapsible', async () => {
    process.env.NEXT_PUBLIC_EDITOR_V2 = '1';
    nav.pathname = '/projects/p2/intelligence';
    render(<DashboardShell orgName="Acme">{null}</DashboardShell>);
    const rail = screen.getByTestId('desktop-rail');
    expect(within(rail).queryByTestId('project-nav-tree')).toBeNull();
    fireEvent.mouseEnter(rail);
    await within(rail).findByText('App 02');
    expect(within(rail).getByTestId('nav-route-p2-intelligence').getAttribute('aria-current')).toBe(
      'page',
    );
    const toggle = within(rail).getByTestId('nav-projects-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('nav-projects-tree-desktop');
    act(() => {
      fireEvent.click(toggle);
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(rail).queryByTestId('project-nav-tree')).toBeNull();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/projects'));
  });
});
