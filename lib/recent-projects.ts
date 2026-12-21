export const RECENT_PROJECTS_KEY = 'lx-recent-projects';
export const MAX_RECENT_PROJECTS = 5;

export type RecentProject = {
  id: string;
  name: string;
  orgSlug: string;
  visitedAt: number;
};

function isValidEntry(v: unknown): v is RecentProject {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    typeof o.name === 'string' &&
    o.name.length > 0 &&
    typeof o.orgSlug === 'string' &&
    typeof o.visitedAt === 'number' &&
    Number.isFinite(o.visitedAt)
  );
}

export function readRecentProjects(): RecentProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidEntry)
      .sort((a, b) => b.visitedAt - a.visitedAt)
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

function writeRecentProjects(items: RecentProject[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(items));
  } catch {
    /* ignore storage quota / privacy errors */
  }
}

export function recordRecentProject(
  project: { id: string; name: string; orgSlug: string },
  now = Date.now(),
): RecentProject[] {
  if (!project.id || !project.name) return readRecentProjects();
  const existing = readRecentProjects().filter((p) => p.id !== project.id);
  const next: RecentProject[] = [
    {
      id: project.id,
      name: project.name,
      orgSlug: project.orgSlug,
      visitedAt: now,
    },
    ...existing,
  ].slice(0, MAX_RECENT_PROJECTS);
  writeRecentProjects(next);
  return next;
}

/**
 * Keep stored recent projects aligned with the latest server project list
 * (updates renamed projects or updated org slugs, drops deleted/other-org projects).
 */
export function syncRecentProjects(
  serverProjects: { id: string; name: string; orgSlug?: string }[],
  fallbackOrgSlug = '',
): RecentProject[] {
  const byId = new Map(serverProjects.map((p) => [p.id, p]));
  const current = readRecentProjects();
  const synced: RecentProject[] = [];
  for (const item of current) {
    const live = byId.get(item.id);
    if (!live) continue;
    synced.push({
      id: live.id,
      name: live.name,
      orgSlug: live.orgSlug ?? fallbackOrgSlug ?? item.orgSlug,
      visitedAt: item.visitedAt,
    });
  }
  writeRecentProjects(synced);
  return synced;
}
