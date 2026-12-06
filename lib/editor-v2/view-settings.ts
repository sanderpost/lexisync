/**
 * Editor v2 view settings (ED-5): which languages you see, in what order,
 * and how key blocks are stacked. Stored per user per project in
 * localStorage and mirrored in the URL so a view is shareable. Filters (what
 * you look for) live elsewhere; this is only how the grid looks.
 */

export type Density = 'compact' | 'comfortable';
export type EnterBehaviour = 'nextKey' | 'nextRow';

export type ViewSettings = {
  /** Visible target languages in display order; null = all project targets. */
  langs: string[] | null;
  /** Show the source row (always the first sub-row of a key). */
  showSource: boolean;
  /** Show hidden languages as a sub-row where their value is missing/empty. */
  showEmpty: boolean;
  density: Density;
  /** Key metadata line (description, max length, tags) in the key column. */
  meta: boolean;
  /** Clamp unfocused language rows to 3 lines. */
  clamp: boolean;
  /** Char count + placeholder check in the language-row chrome. */
  chrome: boolean;
  /** Group by namespace. */
  group: boolean;
  /** Collapse inactive keys to the active language. */
  collapse: boolean;
  /** Enter after save: same language next key (a) or next visible row (b). */
  enter: EnterBehaviour;
  /** Single-key shortcuts (WCAG 2.1.4: can be turned off). */
  singleKeys: boolean;
};

export const DEFAULT_VIEW: ViewSettings = {
  langs: null,
  showSource: true,
  showEmpty: false,
  density: 'compact',
  meta: true,
  clamp: true,
  chrome: true,
  group: true,
  collapse: false,
  enter: 'nextKey',
  singleKeys: true,
};

type BoolField =
  'showSource' | 'showEmpty' | 'meta' | 'clamp' | 'chrome' | 'group' | 'collapse' | 'singleKeys';

/** URL parameter names (shareable views). */
export const VIEW_PARAMS: Record<BoolField, string> = {
  showSource: 'src',
  showEmpty: 'showEmpty',
  meta: 'meta',
  clamp: 'clamp',
  chrome: 'chrome',
  group: 'group',
  collapse: 'collapse',
  singleKeys: 'keys',
};

const BOOL_FIELDS = Object.keys(VIEW_PARAMS) as BoolField[];
const ALL_PARAMS = ['langs', 'density', 'enter', ...Object.values(VIEW_PARAMS)];

export function viewStorageKey(projectId: string, userId?: string | null): string {
  return `lexisync.editorV2.view:${userId || 'anon'}:${projectId}`;
}

function parseBool(raw: string | null): boolean | undefined {
  if (raw === '1' || raw === 'true' || raw === 'on') return true;
  if (raw === '0' || raw === 'false' || raw === 'off') return false;
  return undefined;
}

function parseLangList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

/** Settings present in a URL query (only the fields that are set). */
export function parseViewParams(params: URLSearchParams): Partial<ViewSettings> {
  const out: Partial<ViewSettings> = {};
  const langs = params.get('langs');
  if (langs !== null) out.langs = parseLangList(langs);
  const density = params.get('density');
  if (density === 'compact' || density === 'comfortable') out.density = density;
  const enter = params.get('enter');
  if (enter === 'nextKey' || enter === 'nextRow') out.enter = enter;
  for (const f of BOOL_FIELDS) {
    const v = parseBool(params.get(VIEW_PARAMS[f]));
    if (v !== undefined) out[f] = v;
  }
  return out;
}

/** Tolerant parse of the stored JSON (unknown/broken input is ignored). */
export function parseStoredView(raw: string | null | undefined): Partial<ViewSettings> {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const d = data as Record<string, unknown>;
  const out: Partial<ViewSettings> = {};
  if (d.langs === null) out.langs = null;
  else if (Array.isArray(d.langs) && d.langs.every((x) => typeof x === 'string')) {
    out.langs = parseLangList((d.langs as string[]).join(','));
  }
  if (d.density === 'compact' || d.density === 'comfortable') out.density = d.density;
  if (d.enter === 'nextKey' || d.enter === 'nextRow') out.enter = d.enter;
  for (const f of BOOL_FIELDS) if (typeof d[f] === 'boolean') out[f] = d[f] as boolean;
  return out;
}

/** URL wins over storage, storage wins over defaults. */
export function resolveView(
  stored: Partial<ViewSettings>,
  fromUrl: Partial<ViewSettings>,
): ViewSettings {
  return { ...DEFAULT_VIEW, ...stored, ...fromUrl };
}

/** Write the full view into a query (other params are preserved). */
export function writeViewParams(params: URLSearchParams, view: ViewSettings): URLSearchParams {
  const out = new URLSearchParams(params);
  for (const p of ALL_PARAMS) out.delete(p);
  if (view.langs !== null) out.set('langs', view.langs.join(','));
  if (view.density !== DEFAULT_VIEW.density) out.set('density', view.density);
  if (view.enter !== DEFAULT_VIEW.enter) out.set('enter', view.enter);
  for (const f of BOOL_FIELDS) {
    if (view[f] !== DEFAULT_VIEW[f]) out.set(VIEW_PARAMS[f], view[f] ? '1' : '0');
  }
  return out;
}

/**
 * Resolve visible / hidden target languages against the project. The source
 * is never a target: it is pinned on top via showSource and cannot be
 * reordered below targets.
 */
export function resolveLanguages(
  view: ViewSettings,
  source: string,
  projectLangs: string[],
): { visible: string[]; hidden: string[] } {
  const targets = projectLangs.filter((c) => c !== source);
  const known = new Set(targets);
  const visible =
    view.langs === null ? targets : view.langs.filter((c) => c !== source && known.has(c));
  const shown = new Set(visible);
  return { visible, hidden: targets.filter((c) => !shown.has(c)) };
}

export type RowKind = 'source' | 'target' | 'outside';

export type KeyRow = { lang: string; kind: RowKind };

/**
 * The language sub-rows of one key block, top to bottom.
 *
 * - The source (when shown) is always first.
 * - Visible targets follow in view order.
 * - With showEmpty, hidden languages whose value is missing/empty follow as
 *   'outside' rows (outside the current language set).
 * - With collapse on, an unfocused key shows only the source plus the
 *   language being navigated; the focused key shows everything.
 */
export function computeKeyRows(opts: {
  source: string;
  visible: string[];
  hidden: string[];
  view: Pick<ViewSettings, 'showSource' | 'showEmpty' | 'collapse'>;
  translations: Record<string, string | undefined>;
  focused: boolean;
  activeLang?: string | null;
  /** ED-16: hidden languages revealed for this key only (always shown). */
  revealed?: string[];
}): KeyRow[] {
  const { source, visible, hidden, view, translations, focused, activeLang } = opts;
  const targets: KeyRow[] = visible.map((lang) => ({ lang, kind: 'target' }));
  const revealed = (opts.revealed ?? []).filter(
    (lang) => lang !== source && !visible.includes(lang),
  );
  if (view.showEmpty) {
    for (const lang of hidden) {
      if (!translations[lang]?.trim()) targets.push({ lang, kind: 'outside' });
    }
  }
  for (const lang of revealed) {
    if (!targets.some((r) => r.lang === lang)) targets.push({ lang, kind: 'outside' });
  }
  let shownTargets = targets;
  if (view.collapse && !focused) {
    const active = activeLang ?? visible[0];
    shownTargets = targets.filter((r) => r.lang === active || revealed.includes(r.lang));
  }
  const rows: KeyRow[] = view.showSource ? [{ lang: source, kind: 'source' }] : [];
  rows.push(...shownTargets);
  // A key block is never empty: fall back to the source row.
  return rows.length ? rows : [{ lang: source, kind: 'source' }];
}

/** Preset "Alleen bron + een doeltaal" (replaces the old focus mode). */
export function sourcePlusOne(view: ViewSettings, lang: string): ViewSettings {
  return { ...view, langs: [lang], showSource: true };
}

/** Move a visible language up (-1) or down (+1); the source is never in this list. */
export function moveLang(langs: string[], code: string, delta: -1 | 1): string[] {
  const i = langs.indexOf(code);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= langs.length) return langs;
  const next = [...langs];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Drop `code` before `beforeCode` (drag and drop); null appends. */
export function dropLang(langs: string[], code: string, beforeCode: string | null): string[] {
  if (!langs.includes(code) || code === beforeCode) return langs;
  const rest = langs.filter((c) => c !== code);
  const at = beforeCode === null ? rest.length : rest.indexOf(beforeCode);
  if (at < 0) return langs;
  rest.splice(at, 0, code);
  return rest;
}

/** Toggle a target's visibility; visible order is kept, a shown language is appended. */
export function toggleLang(visible: string[], code: string): string[] {
  return visible.includes(code) ? visible.filter((c) => c !== code) : [...visible, code];
}
