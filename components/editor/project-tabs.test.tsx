// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const i18nState = vi.hoisted(() => ({ lng: 'nl' }));
const navState = vi.hoisted(() => ({ path: '/projects/p1/quality' }));

vi.mock('next/navigation', () => ({ usePathname: () => navState.path }));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => i18nState.lng),
);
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

import { computeVisibleTabCount, ProjectTabHeader, ProjectTabsNav } from './project-tabs';
import { ProjectTabView } from './project-tab-view';
import { ProjectLayoutChrome } from '@/components/project-layout-chrome';

/** UX-03: the tab bar is rendered by the shared project layout, around the section view. */
function renderSection(tab: 'quality' | 'intelligence' | 'releases' | 'cdn') {
  navState.path = `/projects/p1/${tab}`;
  return render(
    <ProjectLayoutChrome projectId="p1">
      <ProjectTabView
        projectId="p1"
        projectName="My App"
        tab={tab}
        languages={tab === 'quality' || tab === 'intelligence' ? ['en', 'nl'] : []}
      />
    </ProjectLayoutChrome>,
  );
}

beforeEach(() => {
  i18nState.lng = 'nl';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('computeVisibleTabCount (NAV-03)', () => {
  it('returns all tabs when unmeasured (SSR/JSDOM fallback)', () => {
    expect(computeVisibleTabCount(0, [90, 80, 95, 75, 95, 90], 70)).toBe(6);
    expect(computeVisibleTabCount(600, [0, 0, 0, 0, 0, 0], 0)).toBe(6);
  });

  it('returns all tabs when every tab fits', () => {
    expect(computeVisibleTabCount(700, [90, 80, 95, 75, 95, 90], 70)).toBe(6);
  });

  it('collapses trailing tabs when container narrows, reserving space for More', () => {
    expect(computeVisibleTabCount(400, [90, 80, 95, 75, 95, 90], 70)).toBe(3);
    expect(computeVisibleTabCount(280, [90, 80, 95, 75, 95, 90], 70)).toBe(2);
    expect(computeVisibleTabCount(100, [90, 80, 95, 75, 95, 90], 70)).toBe(0);
  });
});

describe('project route tabs (ED-22 / NAV-03)', () => {
  it('lists all seven sections including Settings as links with the active one current (NL)', () => {
    render(<ProjectTabsNav projectId="p1" active="quality" />);
    const nav = screen.getByRole('navigation', { name: 'Projectonderdelen' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Overzicht', '/projects/p1'],
      ['Vertalingen', '/projects/p1/translations'],
      ['Varianten', '/projects/p1/variants'],
      ['Kwaliteit', '/projects/p1/quality'],
      ['Intelligence', '/projects/p1/intelligence'],
      ['Releases', '/projects/p1/releases'],
      ['CDN & audit', '/projects/p1/cdn'],
      ['Instellingen', '/projects/p1/settings'],
    ]);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toEqual([links[3]]);
    expect(screen.queryByTestId('project-tabs-more')).toBeNull();
  });

  it('uses English labels including Settings when locale is en', () => {
    i18nState.lng = 'en';
    render(<ProjectTabsNav projectId="p1" active="settings" />);
    const nav = screen.getByRole('navigation', { name: 'Project sections' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'Overview',
      'Translations',
      'Variants',
      'Quality',
      'Intelligence',
      'Releases',
      'CDN & audit',
      'Settings',
    ]);
    expect(screen.getByTestId('project-tab-link-settings').getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('renders ProjectTabHeader without the redundant Projects / <name> breadcrumb', () => {
    render(<ProjectTabHeader projectId="p1" projectName="My App" active={null} />);
    expect(screen.queryByTestId('editor-project-name')).toBeNull();
    expect(screen.queryByRole('navigation', { name: /breadcrumb|kruimelpad/i })).toBeNull();
    const links = within(screen.getByTestId('project-tabs')).getAllByRole('link');
    expect(links).toHaveLength(8);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toHaveLength(0);
  });

  it.each([
    ['quality', 'quality-panel'],
    ['intelligence', 'intelligence-panel'],
  ] as const)(
    '%s route renders its panel with the project languages and no breadcrumb',
    (tab, testId) => {
      renderSection(tab);
      expect(screen.getByTestId(testId).textContent).toBe('en,nl');
      expect(screen.queryByTestId('editor-project-name')).toBeNull();
      expect(screen.getByTestId(`project-tab-link-${tab}`).getAttribute('aria-current')).toBe(
        'page',
      );
      expect(screen.queryByText(/Terug naar de editor/)).toBeNull();
    },
  );

  it.each([
    ['releases', 'releases-panel'],
    ['cdn', 'cdn-panel'],
  ] as const)('%s route renders its standalone panel', (tab, testId) => {
    renderSection(tab);
    expect(screen.getByTestId(testId).textContent).toBe('p1');
    expect(screen.getByTestId(`project-tab-link-${tab}`).getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByTestId('project-tabs')).toHaveLength(1);
  });

  it('collapses trailing tabs into More/Meer dropdown when narrow and supports Esc & outside click', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute('data-testid') === 'project-tabs' ? 380 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === 'SPAN' && this.closest('[aria-hidden="true"]')) {
        return 90;
      }
      return 0;
    });

    i18nState.lng = 'en';
    render(
      <div>
        <button type="button" data-testid="outside">
          Outside
        </button>
        <ProjectTabsNav projectId="p1" active="settings" />
      </div>,
    );

    const moreBtn = screen.getByTestId('project-tabs-more');
    expect(moreBtn.textContent).toContain('More');
    expect(moreBtn.getAttribute('aria-haspopup')).toBe('menu');
    expect(moreBtn.getAttribute('aria-expanded')).toBe('false');
    expect(moreBtn.getAttribute('data-active')).toBe('true');

    fireEvent.click(moreBtn);
    expect(moreBtn.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByTestId('project-tabs-more-menu');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.length).toBeGreaterThan(0);
    const settingsItem = within(menu).getByTestId('project-tab-link-settings');
    expect(settingsItem.getAttribute('aria-current')).toBe('page');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('project-tabs-more-menu')).toBeNull();
    expect(moreBtn.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(moreBtn);
    expect(screen.getByTestId('project-tabs-more-menu')).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByTestId('project-tabs-more-menu')).toBeNull();
  });

  it('shows Meer in Dutch locale when tabs overflow', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute('data-testid') === 'project-tabs' ? 350 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === 'SPAN' && this.closest('[aria-hidden="true"]')) {
        return 90;
      }
      return 0;
    });

    i18nState.lng = 'nl';
    render(<ProjectTabsNav projectId="p1" active="translations" />);
    const moreBtn = screen.getByTestId('project-tabs-more');
    expect(moreBtn.textContent).toContain('Meer');
    expect(moreBtn.getAttribute('data-active')).toBeNull();
  });
});
