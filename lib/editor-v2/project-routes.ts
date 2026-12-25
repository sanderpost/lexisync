/**
 * ED-22 / NAV-03 / UX-01: project sections as real App Router routes.
 *
 *   /projects/[id]               Overview (UX-01: project landing page)
 *   /projects/[id]/translations  Translations (the v2 editor)
 *   /projects/[id]/variants      Variants (UI-10: Content variants)
 *   /projects/[id]/quality       Quality
 *   /projects/[id]/intelligence  Intelligence
 *   /projects/[id]/releases      Releases
 *   /projects/[id]/cdn           CDN & audit
 *   /projects/[id]/settings      Settings
 *
 * The old `?view=` (v2 "Meer") and v1 `?tab=` URLs redirect here, and editor
 * deep links with query params (`key`, `lang`, `flang`, `status`, `search`,
 * `ns`, `variant`, `task`, `flags`) on `/projects/[id]` redirect to
 * `/projects/[id]/translations` preserving the query string.
 */
export type ProjectTab =
  | 'overview'
  | 'translations'
  | 'variants'
  | 'quality'
  | 'intelligence'
  | 'releases'
  | 'cdn'
  | 'settings';

export const PROJECT_TABS: readonly ProjectTab[] = [
  'overview',
  'translations',
  'variants',
  'quality',
  'intelligence',
  'releases',
  'cdn',
  'settings',
];

const EDITOR_DEEP_LINK_PARAMS = [
  'key',
  'lang',
  'flang',
  'status',
  'search',
  'ns',
  'variant',
  'task',
  'flags',
] as const;

export function isProjectTab(v: unknown): v is ProjectTab {
  return typeof v === 'string' && (PROJECT_TABS as readonly string[]).includes(v);
}

export function projectTabHref(projectId: string, tab: ProjectTab): string {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  return tab === 'overview' ? base : `${base}/${tab}`;
}

/**
 * Which project and section a pathname belongs to. `tab` is null for other
 * project sub-pages (e.g. import, memory); null overall outside /projects/[id].
 */
export function parseProjectPath(
  pathname: string,
): { projectId: string; tab: ProjectTab | null } | null {
  const m = /^\/projects\/([^/?#]+)(?:\/([^/?#]+))?\/?$/.exec(pathname);
  if (!m || m[1] === 'new') return null;
  const projectId = decodeURIComponent(m[1]);
  if (!m[2]) return { projectId, tab: 'overview' };
  return { projectId, tab: isProjectTab(m[2]) && m[2] !== 'overview' ? m[2] : null };
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function toSearchParams(params: Params): URLSearchParams {
  if (params instanceof URLSearchParams) return new URLSearchParams(params);
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else if (v !== undefined) p.append(k, v);
  }
  return p;
}

/**
 * Redirect target for an old `/projects/[id]?view=…` (v2 "Meer") or
 * `?tab=…` (v1) URL, or an editor deep link with query params (`key`, `lang`,
 * `flang`, `status`, `search`, `ns`, `variant`, `task`, `flags`) on
 * `/projects/[id]`. Returns null when there is nothing to redirect.
 */
export function legacyTabRedirect(projectId: string, params: Params): string | null {
  const p = toSearchParams(params);
  const raw = p.get('view') ?? p.get('tab');
  if (raw !== null) {
    // v1 section names: `stats` was CDN & audit, `editor` was Translations.
    const tab = raw === 'stats' ? 'cdn' : isProjectTab(raw) ? raw : 'translations';
    p.delete('view');
    p.delete('tab');
    p.delete('cols');
    const qs = p.toString();
    return `${projectTabHref(projectId, tab)}${qs ? `?${qs}` : ''}`;
  }
  if (EDITOR_DEEP_LINK_PARAMS.some((k) => p.has(k))) {
    const qs = p.toString();
    return `${projectTabHref(projectId, 'translations')}${qs ? `?${qs}` : ''}`;
  }
  return null;
}
