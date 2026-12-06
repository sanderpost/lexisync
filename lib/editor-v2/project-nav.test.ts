import { describe, expect, it } from 'vitest';
import {
  PROJECT_NAV_LIMIT,
  currentProjectRoute,
  isProjectsSection,
  nextNavIndex,
  visibleProjects,
} from './project-nav';

const P = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    name: `Project ${String(i).padStart(2, '0')}`,
  }));

describe('project nav (ED-24)', () => {
  it('Projects is active on the dashboard and every project page', () => {
    for (const p of [
      '/',
      '/dashboard',
      '/dashboard/projects',
      '/projects',
      '/projects/p1',
      '/projects/p1/cdn',
      '/projects/new',
    ])
      expect(isProjectsSection(p)).toBe(true);
    for (const p of ['/settings', '/admin', '/dashboard/settings', '/projectsx'])
      expect(isProjectsSection(p)).toBe(false);
  });

  it('sorts by name and caps at the limit', () => {
    const { items, hidden } = visibleProjects([...P(12)].reverse());
    expect(items.map((p) => p.id)).toEqual(P(PROJECT_NAV_LIMIT).map((p) => p.id));
    expect(hidden).toBe(12 - PROJECT_NAV_LIMIT);
    expect(visibleProjects(P(3))).toEqual({ items: P(3), hidden: 0 });
  });

  it('always lists the current project', () => {
    const { items, hidden } = visibleProjects(P(12), { currentId: 'p11' });
    expect(items.at(-1)?.id).toBe('p11');
    expect(items).toHaveLength(PROJECT_NAV_LIMIT + 1);
    expect(hidden).toBe(3);
    expect(visibleProjects(P(12), { currentId: 'p1' }).items).toHaveLength(PROJECT_NAV_LIMIT);
    expect(visibleProjects(P(12), { currentId: 'nope' }).items).toHaveLength(PROJECT_NAV_LIMIT);
  });

  it('filters case-insensitively', () => {
    expect(visibleProjects(P(12), { filter: ' project 1' }).items.map((p) => p.id)).toEqual([
      'p10',
      'p11',
    ]);
    expect(visibleProjects(P(12), { filter: 'zzz', currentId: 'p1' })).toEqual({
      items: [],
      hidden: 0,
    });
    expect(visibleProjects(P(12), { filter: 'project', limit: 2 }).hidden).toBe(10);
  });

  it('reads the current project route', () => {
    expect(currentProjectRoute('/projects/p1/releases')).toEqual({
      projectId: 'p1',
      tab: 'releases',
    });
    expect(currentProjectRoute('/settings')).toBeNull();
  });

  it('moves through items with arrows, Home and End', () => {
    expect(nextNavIndex('ArrowDown', 0, 3)).toBe(1);
    expect(nextNavIndex('ArrowDown', 2, 3)).toBe(2);
    expect(nextNavIndex('ArrowUp', 1, 3)).toBe(0);
    expect(nextNavIndex('ArrowUp', 0, 3)).toBe(0);
    expect(nextNavIndex('Home', 2, 3)).toBe(0);
    expect(nextNavIndex('End', 0, 3)).toBe(2);
    expect(nextNavIndex('x', 0, 3)).toBeNull();
    expect(nextNavIndex('ArrowDown', 0, 0)).toBeNull();
  });
});
