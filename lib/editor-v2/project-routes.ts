/**
 * ED-22: project sections as real App Router routes (Editor v2).
 *
 *   /projects/[id]               Vertalingen (the v2 editor)
 *   /projects/[id]/quality       Kwaliteit
 *   /projects/[id]/intelligence  Intelligence
 *   /projects/[id]/releases      Releases
 *   /projects/[id]/cdn           CDN & audit
 *
 * The old `?view=` (v2 "Meer" menu) and v1 `?tab=` URLs redirect here.
 */
export type ProjectTab = 'translations' | 'quality' | 'intelligence' | 'releases' | 'cdn';

export const PROJECT_TABS: readonly ProjectTab[] = [
  'translations',
  'quality',
  'intelligence',
  'releases',
  'cdn',
];

export const PROJECT_TAB_LABELS: Record<'en' | 'nl', Record<ProjectTab, string>> = {
  nl: {
    translations: 'Vertalingen',
    quality: 'Kwaliteit',
    intelligence: 'Intelligence',
    releases: 'Releases',
    cdn: 'CDN & audit',
  },
  en: {
    translations: 'Translations',
    quality: 'Quality',
    intelligence: 'Intelligence',
    releases: 'Releases',
    cdn: 'CDN & audit',
  },
};

/** Labels for the UI language (`nl`, `nl-BE` → Dutch; everything else English). */
export function projectTabLabels(lng?: string | null): Record<ProjectTab, string> {
  return lng && lng.toLowerCase().split('-')[0] === 'nl'
    ? PROJECT_TAB_LABELS.nl
    : PROJECT_TAB_LABELS.en;
}

export function isProjectTab(v: unknown): v is ProjectTab {
  return typeof v === 'string' && (PROJECT_TABS as readonly string[]).includes(v);
}

export function projectTabHref(projectId: string, tab: ProjectTab): string {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  return tab === 'translations' ? base : `${base}/${tab}`;
}

/**
 * Which project and section a pathname belongs to. `tab` is null for other
 * project pages (e.g. settings); null overall outside /projects/[id].
 */
export function parseProjectPath(
  pathname: string,
): { projectId: string; tab: ProjectTab | null } | null {
  const m = /^\/projects\/([^/?#]+)(?:\/([^/?#]+))?\/?$/.exec(pathname);
  if (!m || m[1] === 'new') return null;
  const projectId = decodeURIComponent(m[1]);
  if (!m[2]) return { projectId, tab: 'translations' };
  return { projectId, tab: isProjectTab(m[2]) && m[2] !== 'translations' ? m[2] : null };
}

/** Tabs of the legacy CatalogEditor (v1), used inside the v2 routes. */
export type CatalogTab = 'editor' | 'quality' | 'intelligence' | 'releases' | 'stats';

const FROM_CATALOG: Record<CatalogTab, ProjectTab> = {
  editor: 'translations',
  quality: 'quality',
  intelligence: 'intelligence',
  releases: 'releases',
  stats: 'cdn',
};

export function projectTabForCatalogTab(tab: CatalogTab): ProjectTab {
  return FROM_CATALOG[tab];
}

export function catalogTabFor(tab: ProjectTab): CatalogTab {
  return tab === 'translations' ? 'editor' : tab === 'cdn' ? 'stats' : tab;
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
 * `?tab=…` (v1) URL, or null when there is nothing to redirect. Unknown
 * values land on Vertalingen. `view`, `tab` and the v1-only `cols` param are
 * dropped (v2 keeps visible languages in Weergave); other params are kept.
 */
export function legacyTabRedirect(projectId: string, params: Params): string | null {
  const p = toSearchParams(params);
  const raw = p.get('view') ?? p.get('tab');
  if (raw === null) return null;
  const tab =
    raw === 'stats' || raw === 'editor'
      ? projectTabForCatalogTab(raw)
      : isProjectTab(raw)
        ? raw
        : 'translations';
  p.delete('view');
  p.delete('tab');
  p.delete('cols');
  const qs = p.toString();
  return `${projectTabHref(projectId, tab)}${qs ? `?${qs}` : ''}`;
}
