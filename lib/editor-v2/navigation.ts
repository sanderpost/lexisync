/**
 * Editor v2 grid model (ED-2): key blocks with stacked language rows,
 * optional namespace group rows, and roving-focus navigation over them.
 * Pure helpers; the React grid lives in components/editor/language-grid.tsx.
 */
import type { EnterBehaviour, KeyRow } from './view-settings';

export type GridKey = { id: string; namespace: string };

export type GridItem<K extends GridKey = GridKey> =
  | { type: 'group'; name: string; count: number; collapsed: boolean }
  | { type: 'key'; key: K; rows: KeyRow[] };

/** A focus stop: a namespace group row or one language row of one key. */
export type FocusPos =
  { type: 'group'; name: string } | { type: 'cell'; keyId: string; lang: string };

export function posId(pos: FocusPos): string {
  return pos.type === 'group' ? `g:${pos.name}` : `c:${pos.keyId}:${pos.lang}`;
}

export function samePos(a: FocusPos | null, b: FocusPos | null): boolean {
  return !!a && !!b && posId(a) === posId(b);
}

/**
 * Items for the virtualiser. With grouping, keys are grouped by namespace
 * (sorted by name); a collapsed group keeps its row but hides its keys.
 * Without grouping, keys stay in the order they were loaded.
 */
export function buildGridItems<K extends GridKey>(
  keys: K[],
  opts: {
    group: boolean;
    collapsed: ReadonlySet<string>;
    rowsFor: (key: K) => KeyRow[];
    counts?: Record<string, number>;
  },
): GridItem<K>[] {
  if (!opts.group) return keys.map((key) => ({ type: 'key', key, rows: opts.rowsFor(key) }));
  const byNs = new Map<string, K[]>();
  for (const k of keys) {
    const list = byNs.get(k.namespace);
    if (list) list.push(k);
    else byNs.set(k.namespace, [k]);
  }
  const out: GridItem<K>[] = [];
  for (const name of [...byNs.keys()].sort((a, b) => a.localeCompare(b))) {
    const list = byNs.get(name)!;
    const collapsed = opts.collapsed.has(name);
    out.push({ type: 'group', name, count: opts.counts?.[name] ?? list.length, collapsed });
    if (collapsed) continue;
    for (const key of list) out.push({ type: 'key', key, rows: opts.rowsFor(key) });
  }
  return out;
}

/** Every focus stop, top to bottom. */
export function focusStops(items: GridItem[]): FocusPos[] {
  const out: FocusPos[] = [];
  for (const it of items) {
    if (it.type === 'group') out.push({ type: 'group', name: it.name });
    else for (const r of it.rows) out.push({ type: 'cell', keyId: it.key.id, lang: r.lang });
  }
  return out;
}

/** Index of the item that holds a focus stop, or -1. */
export function itemIndexForPos(items: GridItem[], pos: FocusPos | null): number {
  if (!pos) return -1;
  return items.findIndex((it) =>
    pos.type === 'group'
      ? it.type === 'group' && it.name === pos.name
      : it.type === 'key' && it.key.id === pos.keyId && it.rows.some((r) => r.lang === pos.lang),
  );
}

/**
 * Move focus by `delta` stops (Arrow Up/Down cross key and group
 * boundaries), or to the first/last stop. Unknown or missing positions
 * start at the first stop. Clamps at the ends.
 */
export function moveFocus(
  items: GridItem[],
  pos: FocusPos | null,
  delta: number | 'first' | 'last',
): FocusPos | null {
  const stops = focusStops(items);
  if (!stops.length) return null;
  if (delta === 'first') return stops[0];
  if (delta === 'last') return stops[stops.length - 1];
  const i = pos ? stops.findIndex((s) => samePos(s, pos)) : -1;
  if (i < 0) return stops[0];
  return stops[Math.max(0, Math.min(stops.length - 1, i + delta))];
}

/**
 * Where focus goes after a save with Enter: the same language in the next
 * key that shows it (default), or simply the next language row. Null when
 * there is nowhere to go.
 */
export function enterTarget(
  items: GridItem[],
  pos: FocusPos,
  mode: EnterBehaviour,
): FocusPos | null {
  if (pos.type !== 'cell') return null;
  if (mode === 'nextRow') {
    const stops = focusStops(items).filter((s) => s.type === 'cell');
    const i = stops.findIndex((s) => samePos(s, pos));
    return i >= 0 && i < stops.length - 1 ? stops[i + 1] : null;
  }
  const at = itemIndexForPos(items, pos);
  for (let i = at + 1; at >= 0 && i < items.length; i++) {
    const it = items[i];
    if (it.type === 'key' && it.rows.some((r) => r.lang === pos.lang)) {
      return { type: 'cell', keyId: it.key.id, lang: pos.lang };
    }
  }
  return null;
}

/** Request the next page this many items before the end is rendered. */
export const PAGE_AHEAD = 15;

export function shouldPage(opts: {
  lastRenderedIndex: number;
  count: number;
  hasMore: boolean;
  loading: boolean;
}): boolean {
  if (!opts.hasMore || opts.loading || opts.lastRenderedIndex < 0) return false;
  return opts.lastRenderedIndex >= opts.count - 1 - PAGE_AHEAD;
}
