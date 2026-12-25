// @vitest-environment jsdom
/** UX-03: shared project layout keeps the navbar + project tab bar mounted across tabs. */
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loadProjectPage, navState } = vi.hoisted(() => ({
  loadProjectPage: vi.fn(async (projectId: string) => ({
    userId: 'u1',
    project: { id: projectId, name: 'My App' },
    shell: { orgName: 'Acme', projectId, projectName: 'My App' },
  })),
  navState: { path: '/projects/p1' },
}));

vi.mock('./load-project', () => ({ loadProjectPage }));
vi.mock('next/navigation', () => ({ usePathname: () => navState.path }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) =>
    React.createElement('a', { href, ...rest }, children),
}));
vi.mock('@/components/dashboard-shell', () => ({
  DashboardShell: (p: any) =>
    React.createElement(
      'div',
      { 'data-testid': 'shell', 'data-project': p.projectName },
      p.children,
    ),
}));

import ProjectLayout from './layout';
import { ProjectLayoutChrome, useProjectChrome } from '@/components/project-layout-chrome';

const params = Promise.resolve({ projectId: 'p1' });

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('shared project layout (UX-03)', () => {
  it('renders DashboardShell and the project tab bar around the page', async () => {
    navState.path = '/projects/p1';
    const el = await ProjectLayout({
      children: React.createElement('p', { 'data-testid': 'page' }, 'overview'),
      params,
    });
    render(el);
    expect(loadProjectPage).toHaveBeenCalledWith('p1', '/projects/p1');
    expect(screen.getByTestId('shell').getAttribute('data-project')).toBe('My App');
    expect(screen.getByTestId('shell').contains(screen.getByTestId('project-layout-chrome'))).toBe(
      true,
    );
    expect(screen.getByTestId('project-tab-header')).toBeTruthy();
    expect(screen.getByTestId('project-tab-link-overview').getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByTestId('page').textContent).toBe('overview');
  });

  it.each([
    ['/projects/p1/quality', 'quality', 'project-tab-header'],
    ['/projects/p1/settings', 'settings', 'project-tab-header'],
    ['/projects/p1/variants', 'variants', 'project-tab-header'],
    ['/projects/p1/translations', 'translations', 'editor-topbar'],
  ])('marks the active tab for %s', (path, tab, testId) => {
    navState.path = path;
    render(
      React.createElement(
        ProjectLayoutChrome,
        { projectId: 'p1', children: React.createElement('span', null, 'child') },
        React.createElement('span', null, 'child'),
      ),
    );
    expect(screen.getByTestId(testId)).toBeTruthy();
    expect(screen.getByTestId(`project-tab-link-${tab}`).getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByTestId('project-tabs')).toHaveLength(1);
  });

  it.each(['/projects/p1/import', '/projects/p1/memory'])(
    'renders the tab bar without an active tab on %s',
    (path) => {
      navState.path = path;
      render(
        React.createElement(
          ProjectLayoutChrome,
          { projectId: 'p1', children: React.createElement('span', null, 'child') },
          React.createElement('span', null, 'child'),
        ),
      );
      const links = screen.getAllByTestId(/^project-tab-link-/);
      expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toHaveLength(0);
    },
  );

  it('exposes an actions slot for the editor top-bar actions', () => {
    navState.path = '/projects/p1/translations';
    function Probe() {
      const chrome = useProjectChrome();
      return React.createElement(
        'span',
        { 'data-testid': 'probe' },
        chrome ? (chrome.slot ? 'slot' : 'pending') : 'none',
      );
    }
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Probe),
        React.createElement(ProjectLayoutChrome, {
          projectId: 'p1',
          children: React.createElement(Probe),
        }),
      ),
    );
    const probes = screen.getAllByTestId('probe').map((p) => p.textContent);
    expect(probes).toEqual(['none', 'slot']);
    expect(document.querySelector('[data-project-tab-actions]')).toBeTruthy();
  });
});
