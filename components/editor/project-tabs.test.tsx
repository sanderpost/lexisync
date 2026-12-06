// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/catalog-editor', () => ({
  CatalogEditor: () => <div data-testid="catalog-editor" />,
}));
vi.mock('@/components/project-releases-panel', () => ({
  ProjectReleasesPanel: (p: any) => <div data-testid="releases-panel">{p.projectId}</div>,
}));
vi.mock('@/components/project-cdn-panel', () => ({
  ProjectCdnPanel: (p: any) => <div data-testid="cdn-panel">{p.projectId}</div>,
}));
vi.mock('@/components/project-quality-panel', () => ({
  ProjectQualityPanel: (p: any) => <div data-testid="quality-panel">{p.languages.join(',')}</div>,
}));
vi.mock('@/components/project-intelligence-panel', () => ({
  ProjectIntelligencePanel: (p: any) => (
    <div data-testid="intelligence-panel">{p.languages.join(',')}</div>
  ),
}));

import { ProjectTabsNav } from './project-tabs';
import { ProjectTabView } from './project-tab-view';

afterEach(cleanup);

describe('project route tabs (ED-22)', () => {
  it('lists the five sections as links with the active one current', () => {
    render(<ProjectTabsNav projectId="p1" active="quality" />);
    const nav = screen.getByRole('navigation', { name: 'Projectonderdelen' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Vertalingen', '/projects/p1'],
      ['Kwaliteit', '/projects/p1/quality'],
      ['Intelligence', '/projects/p1/intelligence'],
      ['Releases', '/projects/p1/releases'],
      ['CDN & audit', '/projects/p1/cdn'],
    ]);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toEqual([links[1]]);
  });

  it.each([
    ['quality', 'quality-panel'],
    ['intelligence', 'intelligence-panel'],
  ] as const)('%s route renders its panel with the project languages', (tab, testId) => {
    render(
      <ProjectTabView projectId="p1" projectName="My App" tab={tab} languages={['en', 'nl']} />,
    );
    expect(screen.getByTestId(testId).textContent).toBe('en,nl');
    expect(screen.getByTestId('editor-project-name').textContent).toBe('My App');
    expect(screen.getByTestId(`project-tab-link-${tab}`).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText(/Terug naar de editor/)).toBeNull();
  });

  it.each([
    ['releases', 'releases-panel'],
    ['cdn', 'cdn-panel'],
  ] as const)('%s route renders its standalone panel, not the v1 editor', (tab, testId) => {
    render(<ProjectTabView projectId="p1" projectName="My App" tab={tab} languages={[]} />);
    expect(screen.getByTestId(testId).textContent).toBe('p1');
    expect(screen.queryByTestId('catalog-editor')).toBeNull();
    expect(screen.getByTestId(`project-tab-link-${tab}`).getAttribute('aria-current')).toBe('page');
  });
});
