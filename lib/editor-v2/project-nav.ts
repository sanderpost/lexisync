/**
 * ED-24: app sidebar project navigation (pure helpers).
 */
import { parseProjectPath } from './project-routes';

export type NavProject = { id: string; name: string };

/** Projects shown before the filter box / "Alle projecten" kick in. */
export const PROJECT_NAV_LIMIT = 8;

/** "Projects" is the active app section on the dashboard and all project pages. */
export function isProjectsSection(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/projects') ||
    pathname === '/projects' ||
    pathname.startsWith('/projects/')
  );
}

/**
 * Projects to list: name-sorted, filtered by a case-insensitive substring,
 * capped at `limit`. The current project is always listed (appended when it
 * falls beyond the cap). `hidden` counts the matches that were cut off.
 */
export function visibleProjects(
  projects: NavProject[],
  opts: { filter?: string; currentId?: string | null; limit?: number } = {},
): { items: NavProject[]; hidden: number } {
  const limit = opts.limit ?? PROJECT_NAV_LIMIT;
  const q = (opts.filter ?? '').trim().toLowerCase();
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name));
  const matches = q ? sorted.filter((p) => p.name.toLowerCase().includes(q)) : sorted;
  const items = matches.slice(0, limit);
  const current = opts.currentId ? matches.find((p) => p.id === opts.currentId) : undefined;
  if (current && !items.includes(current)) items.push(current);
  return { items, hidden: matches.length - items.length };
}

/** Current project and section from the pathname (null outside a project). */
export function currentProjectRoute(pathname: string) {
  return parseProjectPath(pathname);
}

/**
 * Keyboard movement through the flat list of focusable tree items: Up/Down
 * move, Home/End jump. Returns the next index or null for other keys.
 */
export function nextNavIndex(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return Math.min(count - 1, index + 1);
  if (key === 'ArrowUp') return Math.max(0, index - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
