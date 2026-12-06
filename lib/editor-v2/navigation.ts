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

/**
 * ED-27: lookup tables for one items array, built once per array in one cheap
 * pass (no per-stop objects), so a key press on a 10k catalog is O(1) / O(log n)
 * instead of walking every stop. Items arrays are treated as immutable: a
 * change builds a new array, which gets a new index.
 */
type NavIndex = {
  keyAt: Map<string, number>;
  groupAt: Map<string, number>;
  /** stopStart[i] = index of item i's first stop; stopStart[items.length] = total. */
  stopStart: number[];
};
const navCache = new WeakMap<GridItem[], NavIndex>();

function navIndex(items: GridItem[]): NavIndex {
  const hit = navCache.get(items);
  if (hit) return hit;
  const keyAt = new Map<string, number>();
  const groupAt = new Map<string, number>();
  const stopStart: number[] = [];
  let n = 0;
  items.forEach((it, i) => {
    stopStart.push(n);
    if (it.type === 'group') {
      if (!groupAt.has(it.name)) groupAt.set(it.name, i);
      n += 1;
    } else {
      if (!keyAt.has(it.key.id)) keyAt.set(it.key.id, i);
      n += it.rows.length;
    }
  });
  stopStart.push(n);
  const index = { keyAt, groupAt, stopStart };
  navCache.set(items, index);
  return index;
}

/** Stop number of `pos` (top to bottom), or -1. */
function stopIndex(items: GridItem[], pos: FocusPos): number {
  const { stopStart } = navIndex(items);
  const at = itemIndexForPos(items, pos);
  if (at < 0) return -1;
  const it = items[at];
  return it.type === 'group'
    ? stopStart[at]
    : stopStart[at] + it.rows.findIndex((r) => r.lang === (pos as { lang: string }).lang);
}

/** The stop with number `n` (0 ≤ n < total). */
function stopAt(items: GridItem[], n: number): FocusPos {
  const { stopStart } = navIndex(items);
  let lo = 0;
  let hi = items.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (stopStart[mid] <= n) lo = mid;
    else hi = mid - 1;
  }
  const it = items[lo];
  return it.type === 'group'
    ? { type: 'group', name: it.name }
    : { type: 'cell', keyId: it.key.id, lang: it.rows[n - stopStart[lo]].lang };
}

/** Number of focus stops. */
export function stopCount(items: GridItem[]): number {
  const { stopStart } = navIndex(items);
  return stopStart[stopStart.length - 1];
}

/** The first focus stop, or null when there is none. */
export function firstStop(items: GridItem[]): FocusPos | null {
  return stopCount(items) ? stopAt(items, 0) : null;
}

/** Index of the item that holds a focus stop, or -1. */
export function itemIndexForPos(items: GridItem[], pos: FocusPos | null): number {
  if (!pos) return -1;
  const { keyAt, groupAt } = navIndex(items);
  if (pos.type === 'group') return groupAt.get(pos.name) ?? -1;
  const at = keyAt.get(pos.keyId);
  if (at === undefined) return -1;
  const it = items[at] as Extract<GridItem, { type: 'key' }>;
  return it.rows.some((r) => r.lang === pos.lang) ? at : -1;
}

/** Whether `pos` is a focus stop in `items`. */
export function hasStop(items: GridItem[], pos: FocusPos | null): boolean {
  return itemIndexForPos(items, pos) >= 0;
}

/**
 * ED-27: `items` with one key's rows replaced (the focused key in collapse
 * mode). Returns `items` itself when that key is absent or its rows are equal,
 * so focus moves that don't change the layout keep every index and memo.
 */
export function withKeyRows<K extends GridKey>(
  items: GridItem<K>[],
  keyId: string | null,
  rowsFor: (key: K) => KeyRow[],
): GridItem<K>[] {
  if (keyId === null) return items;
  const at = navIndex(items).keyAt.get(keyId);
  if (at === undefined) return items;
  const it = items[at] as Extract<GridItem<K>, { type: 'key' }>;
  const rows = rowsFor(it.key);
  const same =
    rows.length === it.rows.length &&
    rows.every((r, i) => r.lang === it.rows[i].lang && r.kind === it.rows[i].kind);
  if (same) return items;
  const next = items.slice();
  next[at] = { ...it, rows };
  return next;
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
  const total = stopCount(items);
  if (!total) return null;
  if (delta === 'first') return stopAt(items, 0);
  if (delta === 'last') return stopAt(items, total - 1);
  const i = pos ? stopIndex(items, pos) : -1;
  if (i < 0) return stopAt(items, 0);
  return stopAt(items, Math.max(0, Math.min(total - 1, i + delta)));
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
    const i = stopIndex(items, pos);
    if (i < 0) return null;
    const total = stopCount(items);
    for (let j = i + 1; j < total; j++) {
      const next = stopAt(items, j);
      if (next.type === 'cell') return next;
    }
    return null;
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

/**
 * The same language in the previous/next key (Alt+Up/Down), skipping group
 * rows and any languages in between. When that key does not show the
 * language, focus lands on its first visible row and `fallback` is true so
 * the UI can announce why. Null at the ends.
 */
export function sameLangInKey(
  items: GridItem[],
  pos: FocusPos | null,
  delta: 1 | -1,
): { pos: FocusPos; fallback: boolean } | null {
  if (!pos || pos.type !== 'cell') return null;
  const at = itemIndexForPos(items, pos);
  if (at < 0) return null;
  for (let i = at + delta; i >= 0 && i < items.length; i += delta) {
    const it = items[i];
    if (it.type !== 'key') continue;
    const has = it.rows.some((r) => r.lang === pos.lang);
    return {
      pos: { type: 'cell', keyId: it.key.id, lang: has ? pos.lang : it.rows[0].lang },
      fallback: !has,
    };
  }
  return null;
}

/**
 * The previous/next key (Cmd/Ctrl+Up/Down, [ and ]): same language when the
 * key shows it, otherwise its first row. From a group row, the first key
 * after (or the last key before) it.
 */
export function adjacentKey(
  items: GridItem[],
  pos: FocusPos | null,
  delta: 1 | -1,
): FocusPos | null {
  const at = itemIndexForPos(items, pos);
  if (at < 0) return null;
  const lang = pos!.type === 'cell' ? pos!.lang : null;
  for (let i = at + delta; i >= 0 && i < items.length; i += delta) {
    const it = items[i];
    if (it.type !== 'key') continue;
    const has = lang !== null && it.rows.some((r) => r.lang === lang);
    return { type: 'cell', keyId: it.key.id, lang: has ? lang! : it.rows[0].lang };
  }
  return null;
}

/**
 * N / P (ED-6): the next/previous key that shows the focused language and
 * needs attention there. Only loaded keys are searched; null when none.
 */
export function attentionKey<K extends GridKey>(
  items: GridItem<K>[],
  pos: FocusPos | null,
  delta: 1 | -1,
  needsWork: (key: K, lang: string) => boolean,
): FocusPos | null {
  if (!pos || pos.type !== 'cell') return null;
  const at = itemIndexForPos(items, pos);
  for (let i = at + delta; i >= 0 && i < items.length; i += delta) {
    const it = items[i];
    if (it.type !== 'key' || !it.rows.some((r) => r.lang === pos.lang)) continue;
    if (needsWork(it.key, pos.lang)) return { type: 'cell', keyId: it.key.id, lang: pos.lang };
  }
  return null;
}
