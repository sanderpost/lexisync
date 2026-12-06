import { describe, expect, it } from 'vitest';
import {
  PROJECT_TABS,
  PROJECT_TAB_LABELS,
  catalogTabFor,
  isProjectTab,
  legacyTabRedirect,
  parseProjectPath,
  projectTabForCatalogTab,
  projectTabHref,
  projectTabLabels,
} from './project-routes';

describe('project routes (ED-22)', () => {
  it('builds route hrefs; translations is the project root', () => {
    expect(PROJECT_TABS.map((t) => projectTabHref('p1', t))).toEqual([
      '/projects/p1',
      '/projects/p1/quality',
      '/projects/p1/intelligence',
      '/projects/p1/releases',
      '/projects/p1/cdn',
    ]);
    expect(projectTabHref('a b', 'cdn')).toBe('/projects/a%20b/cdn');
  });

  it('labels follow the UI language', () => {
    expect(projectTabLabels('nl').translations).toBe('Vertalingen');
    expect(projectTabLabels('nl-BE')).toBe(PROJECT_TAB_LABELS.nl);
    expect(projectTabLabels('en').quality).toBe('Quality');
    expect(projectTabLabels(undefined)).toBe(PROJECT_TAB_LABELS.en);
    expect(projectTabLabels(null)).toBe(PROJECT_TAB_LABELS.en);
  });

  it('parses project pathnames', () => {
    expect(parseProjectPath('/projects/p1')).toEqual({ projectId: 'p1', tab: 'translations' });
    expect(parseProjectPath('/projects/p1/')).toEqual({ projectId: 'p1', tab: 'translations' });
    expect(parseProjectPath('/projects/p1/quality')).toEqual({ projectId: 'p1', tab: 'quality' });
    expect(parseProjectPath('/projects/p1/cdn')).toEqual({ projectId: 'p1', tab: 'cdn' });
    expect(parseProjectPath('/projects/a%20b/releases')).toEqual({
      projectId: 'a b',
      tab: 'releases',
    });
    expect(parseProjectPath('/projects/p1/settings')).toEqual({ projectId: 'p1', tab: null });
    expect(parseProjectPath('/projects/p1/translations')).toEqual({ projectId: 'p1', tab: null });
    expect(parseProjectPath('/projects/new')).toBeNull();
    expect(parseProjectPath('/projects')).toBeNull();
    expect(parseProjectPath('/settings')).toBeNull();
    expect(parseProjectPath('/projects/p1/quality/x')).toBeNull();
  });

  it('maps legacy catalog tabs both ways', () => {
    expect(projectTabForCatalogTab('editor')).toBe('translations');
    expect(projectTabForCatalogTab('stats')).toBe('cdn');
    expect(projectTabForCatalogTab('releases')).toBe('releases');
    expect(catalogTabFor('translations')).toBe('editor');
    expect(catalogTabFor('cdn')).toBe('stats');
    expect(catalogTabFor('quality')).toBe('quality');
    expect(isProjectTab('quality')).toBe(true);
    expect(isProjectTab('stats')).toBe(false);
    expect(isProjectTab(3)).toBe(false);
  });

  it('redirects old ?view= and ?tab= URLs to the routes', () => {
    const r = (q: string) => legacyTabRedirect('p1', new URLSearchParams(q));
    expect(r('view=quality&cols=en')).toBe('/projects/p1/quality');
    expect(r('view=intelligence')).toBe('/projects/p1/intelligence');
    expect(r('view=releases&status=draft&flang=nl')).toBe(
      '/projects/p1/releases?status=draft&flang=nl',
    );
    expect(r('view=stats')).toBe('/projects/p1/cdn');
    expect(r('view=cdn')).toBe('/projects/p1/cdn');
    expect(r('tab=intelligence')).toBe('/projects/p1/intelligence');
    expect(r('tab=editor&cols=en,nl&flags=stale')).toBe('/projects/p1?flags=stale');
    expect(r('view=bogus')).toBe('/projects/p1');
    expect(r('cols=en')).toBeNull();
    expect(r('')).toBeNull();
  });

  it('accepts Next.js searchParams records', () => {
    expect(
      legacyTabRedirect('p1', { view: 'quality', flags: ['a', 'b'], status: undefined, q: 'x' }),
    ).toBe('/projects/p1/quality?flags=a&flags=b&q=x');
    expect(legacyTabRedirect('p1', { q: 'x' })).toBeNull();
  });
});
