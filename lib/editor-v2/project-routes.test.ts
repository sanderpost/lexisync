import { describe, expect, it } from 'vitest';
import {
  PROJECT_TABS,
  isProjectTab,
  legacyTabRedirect,
  parseProjectPath,
  projectTabHref,
} from './project-routes';

describe('project routes (ED-22 / UX-01)', () => {
  it('builds route hrefs; overview is the project root', () => {
    expect(PROJECT_TABS.map((t) => projectTabHref('p1', t))).toEqual([
      '/projects/p1',
      '/projects/p1/translations',
      '/projects/p1/variants',
      '/projects/p1/quality',
      '/projects/p1/intelligence',
      '/projects/p1/releases',
      '/projects/p1/cdn',
      '/projects/p1/settings',
    ]);
    expect(projectTabHref('a/b', 'cdn')).toBe('/projects/a%2Fb/cdn');
  });

  it('parses project pathnames', () => {
    expect(parseProjectPath('/projects/p1')).toEqual({ projectId: 'p1', tab: 'overview' });
    expect(parseProjectPath('/projects/p1/')).toEqual({ projectId: 'p1', tab: 'overview' });
    expect(parseProjectPath('/projects/p1/translations')).toEqual({
      projectId: 'p1',
      tab: 'translations',
    });
    expect(parseProjectPath('/projects/p1/quality')).toEqual({ projectId: 'p1', tab: 'quality' });
    expect(parseProjectPath('/projects/p1/cdn')).toEqual({ projectId: 'p1', tab: 'cdn' });
    expect(parseProjectPath('/projects/p1/settings')).toEqual({ projectId: 'p1', tab: 'settings' });
    expect(parseProjectPath('/projects/p1/import')).toEqual({ projectId: 'p1', tab: null });
    expect(parseProjectPath('/projects/p1/overview')).toEqual({ projectId: 'p1', tab: null });
    expect(parseProjectPath('/projects/new')).toBeNull();
    expect(parseProjectPath('/dashboard')).toBeNull();
    expect(isProjectTab('overview')).toBe(true);
    expect(isProjectTab('releases')).toBe(true);
    expect(isProjectTab('stats')).toBe(false);
  });

  it('redirects old ?view= and ?tab= URLs to the routes', () => {
    expect(legacyTabRedirect('p1', {})).toBeNull();
    expect(legacyTabRedirect('p1', { view: 'quality' })).toBe('/projects/p1/quality');
    expect(legacyTabRedirect('p1', { view: 'releases' })).toBe('/projects/p1/releases');
    expect(legacyTabRedirect('p1', { view: 'cdn' })).toBe('/projects/p1/cdn');
    expect(legacyTabRedirect('p1', { tab: 'stats' })).toBe('/projects/p1/cdn');
    expect(legacyTabRedirect('p1', { tab: 'intelligence' })).toBe('/projects/p1/intelligence');
    expect(legacyTabRedirect('p1', { tab: 'editor' })).toBe('/projects/p1/translations');
    expect(legacyTabRedirect('p1', { tab: 'overview' })).toBe('/projects/p1');
    expect(legacyTabRedirect('p1', { view: 'unknown', cols: 'en,nl', flags: 'stale' })).toBe(
      '/projects/p1/translations?flags=stale',
    );
  });

  it('redirects editor deep links on /projects/[id] to /projects/[id]/translations preserving query string', () => {
    expect(legacyTabRedirect('p1', { status: 'draft' })).toBe(
      '/projects/p1/translations?status=draft',
    );
    expect(legacyTabRedirect('p1', { release: '1.0' })).toBe(
      '/projects/p1/translations?release=1.0',
    );
    expect(legacyTabRedirect('p1', { lang: 'nl', status: 'missing' })).toBe(
      '/projects/p1/translations?lang=nl&status=missing',
    );
    expect(legacyTabRedirect('p1', { key: 'k1', variant: 'acme' })).toBe(
      '/projects/p1/translations?key=k1&variant=acme',
    );
    expect(legacyTabRedirect('p1', { search: 'hello', ns: 'common' })).toBe(
      '/projects/p1/translations?search=hello&ns=common',
    );
    expect(legacyTabRedirect('p1', { task: 't1' })).toBe('/projects/p1/translations?task=t1');
    expect(legacyTabRedirect('p1', new URLSearchParams('status=draft&lang=nl'))).toBe(
      '/projects/p1/translations?status=draft&lang=nl',
    );
    expect(legacyTabRedirect('p1', { view: 'cdn', tag: ['a', 'b'], empty: undefined })).toBe(
      '/projects/p1/cdn?tag=a&tag=b',
    );
  });
});
