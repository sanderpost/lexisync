import { describe, expect, it } from 'vitest';
import {
  buildGridItems,
  enterTarget,
  focusStops,
  itemIndexForPos,
  moveFocus,
  posId,
  adjacentKey,
  attentionKey,
  sameLangInKey,
  samePos,
  shouldPage,
  firstStop,
  hasStop,
  stopCount,
  withKeyRows,
  type FocusPos,
  type GridItem,
} from './navigation';
import type { KeyRow } from './view-settings';

const keys = [
  { id: 'a', namespace: 'web' },
  { id: 'b', namespace: 'app' },
  { id: 'c', namespace: 'web' },
];
const rows = (langs: string[]): KeyRow[] =>
  langs.map((lang, i) => ({ lang, kind: i === 0 ? 'source' : 'target' }));
const rowsFor = (k: { id: string }) => (k.id === 'b' ? rows(['en']) : rows(['en', 'nl']));

describe('buildGridItems', () => {
  it('groups by namespace, sorted, with counts', () => {
    const items = buildGridItems(keys, { group: true, collapsed: new Set(), rowsFor });
    expect(items.map((i) => (i.type === 'group' ? `#${i.name}:${i.count}` : i.key.id))).toEqual([
      '#app:1',
      'b',
      '#web:2',
      'a',
      'c',
    ]);
  });

  it('collapsed groups keep their row but hide keys; counts can come from the server', () => {
    const items = buildGridItems(keys, {
      group: true,
      collapsed: new Set(['web']),
      rowsFor,
      counts: { web: 900 },
    });
    expect(items).toHaveLength(3);
    expect(items[2]).toEqual({ type: 'group', name: 'web', count: 900, collapsed: true });
  });

  it('flat without grouping, in load order', () => {
    const items = buildGridItems(keys, { group: false, collapsed: new Set(), rowsFor });
    expect(items.map((i) => i.type === 'key' && i.key.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('focus navigation', () => {
  const items = buildGridItems(keys, { group: true, collapsed: new Set(), rowsFor }) as GridItem[];

  it('lists stops across groups and keys', () => {
    expect(focusStops(items).map(posId)).toEqual([
      'g:app',
      'c:b:en',
      'g:web',
      'c:a:en',
      'c:a:nl',
      'c:c:en',
      'c:c:nl',
    ]);
  });

  it('moves up/down across key boundaries and clamps at the ends', () => {
    const p = { type: 'cell', keyId: 'a', lang: 'nl' } as const;
    expect(posId(moveFocus(items, p, 1)!)).toBe('c:c:en');
    expect(posId(moveFocus(items, p, -1)!)).toBe('c:a:en');
    expect(posId(moveFocus(items, p, -3)!)).toBe('c:b:en');
    expect(posId(moveFocus(items, p, 99)!)).toBe('c:c:nl');
    expect(posId(moveFocus(items, p, -99)!)).toBe('g:app');
    expect(posId(moveFocus(items, p, 'first')!)).toBe('g:app');
    expect(posId(moveFocus(items, p, 'last')!)).toBe('c:c:nl');
  });

  it('starts at the first stop when focus is missing or stale', () => {
    expect(posId(moveFocus(items, null, 1)!)).toBe('g:app');
    expect(posId(moveFocus(items, { type: 'cell', keyId: 'zz', lang: 'en' }, 1)!)).toBe('g:app');
    expect(moveFocus([], null, 1)).toBeNull();
  });

  it('finds the item for a position', () => {
    expect(itemIndexForPos(items, { type: 'group', name: 'web' })).toBe(2);
    expect(itemIndexForPos(items, { type: 'cell', keyId: 'c', lang: 'nl' })).toBe(4);
    expect(itemIndexForPos(items, { type: 'cell', keyId: 'b', lang: 'nl' })).toBe(-1);
    expect(itemIndexForPos(items, null)).toBe(-1);
  });

  it('samePos', () => {
    expect(samePos({ type: 'group', name: 'x' }, { type: 'group', name: 'x' })).toBe(true);
    expect(samePos(null, { type: 'group', name: 'x' })).toBe(false);
  });
});

describe('enterTarget', () => {
  const items = buildGridItems(keys, { group: true, collapsed: new Set(), rowsFor }) as GridItem[];
  const at = (keyId: string, lang: string) => ({ type: 'cell', keyId, lang }) as const;

  it('nextKey: same language in the next key that shows it, skipping keys without it', () => {
    expect(enterTarget(items, at('b', 'en'), 'nextKey')).toEqual(at('a', 'en'));
    expect(enterTarget(items, at('a', 'nl'), 'nextKey')).toEqual(at('c', 'nl'));
    expect(enterTarget(items, at('c', 'nl'), 'nextKey')).toBeNull();
    expect(enterTarget(items, at('zz', 'nl'), 'nextKey')).toBeNull();
  });

  it('nextRow: the next language row, skipping group rows', () => {
    expect(enterTarget(items, at('b', 'en'), 'nextRow')).toEqual(at('a', 'en'));
    expect(enterTarget(items, at('a', 'en'), 'nextRow')).toEqual(at('a', 'nl'));
    expect(enterTarget(items, at('c', 'nl'), 'nextRow')).toBeNull();
    expect(enterTarget(items, at('zz', 'nl'), 'nextRow')).toBeNull();
  });

  it('group rows have no enter target', () => {
    expect(enterTarget(items, { type: 'group', name: 'web' }, 'nextKey')).toBeNull();
  });
});

describe('shouldPage', () => {
  it('pages before the end is reached', () => {
    const base = { count: 100, hasMore: true, loading: false };
    expect(shouldPage({ ...base, lastRenderedIndex: 50 })).toBe(false);
    expect(shouldPage({ ...base, lastRenderedIndex: 84 })).toBe(true);
    expect(shouldPage({ ...base, lastRenderedIndex: 99, hasMore: false })).toBe(false);
    expect(shouldPage({ ...base, lastRenderedIndex: 99, loading: true })).toBe(false);
    expect(shouldPage({ ...base, lastRenderedIndex: -1, count: 0 })).toBe(false);
  });
});

describe('sameLangInKey / adjacentKey (ED-3)', () => {
  // a: en nl | b: en | c: en nl  (grouped: #app b, #web a c)
  const items = buildGridItems(
    [
      { id: 'a', namespace: 'x' },
      { id: 'b', namespace: 'x' },
      { id: 'c', namespace: 'y' },
    ],
    {
      group: true,
      collapsed: new Set(),
      rowsFor: (k) => (k.id === 'b' ? rows(['en']) : rows(['en', 'nl', 'de'])),
    },
  ) as GridItem[];
  const at = (keyId: string, lang: string) => ({ type: 'cell', keyId, lang }) as const;

  it('lands on the same language, skipping languages and group rows in between', () => {
    expect(sameLangInKey(items, at('b', 'en'), 1)).toEqual({ pos: at('c', 'en'), fallback: false });
    expect(sameLangInKey(items, at('c', 'de'), -1)).toEqual({ pos: at('b', 'en'), fallback: true });
    expect(sameLangInKey(items, at('a', 'de'), 1)).toEqual({ pos: at('b', 'en'), fallback: true });
    expect(sameLangInKey(items, at('c', 'nl'), 1)).toBeNull();
    expect(sameLangInKey(items, { type: 'group', name: 'x' }, 1)).toBeNull();
    expect(sameLangInKey(items, null, 1)).toBeNull();
    expect(sameLangInKey(items, at('zz', 'nl'), 1)).toBeNull();
  });

  it('moves key by key, keeping the language when shown', () => {
    expect(adjacentKey(items, at('a', 'nl'), 1)).toEqual(at('b', 'en'));
    expect(adjacentKey(items, at('a', 'en'), 1)).toEqual(at('b', 'en'));
    expect(adjacentKey(items, at('c', 'de'), -1)).toEqual(at('b', 'en'));
    expect(adjacentKey(items, at('b', 'en'), -1)).toEqual(at('a', 'en'));
    expect(adjacentKey(items, { type: 'group', name: 'y' }, 1)).toEqual(at('c', 'en'));
    expect(adjacentKey(items, at('c', 'en'), 1)).toBeNull();
    expect(adjacentKey(items, null, 1)).toBeNull();
  });
});

describe('attentionKey (ED-6)', () => {
  const items = buildGridItems([...keys, { id: 'd', namespace: 'web' }], {
    group: true,
    collapsed: new Set(),
    rowsFor,
  });
  const needs = (k: { id: string }) => k.id !== 'c';
  it('finds the next/previous key needing work in the same language', () => {
    expect(attentionKey(items, { type: 'cell', keyId: 'a', lang: 'nl' }, 1, needs)).toEqual({
      type: 'cell',
      keyId: 'd',
      lang: 'nl',
    });
    expect(attentionKey(items, { type: 'cell', keyId: 'd', lang: 'nl' }, -1, needs)).toEqual({
      type: 'cell',
      keyId: 'a',
      lang: 'nl',
    });
    // b has no nl row; the source language works too.
    expect(attentionKey(items, { type: 'cell', keyId: 'b', lang: 'en' }, 1, needs)).toMatchObject({
      keyId: 'a',
    });
  });
  it('null without a cell focus or when nothing needs work', () => {
    expect(attentionKey(items, null, 1, needs)).toBeNull();
    expect(attentionKey(items, { type: 'group', name: 'web' }, 1, needs)).toBeNull();
    expect(attentionKey(items, { type: 'cell', keyId: 'd', lang: 'nl' }, 1, needs)).toBeNull();
  });
});

describe('ED-27 indexed navigation', () => {
  const grouped = buildGridItems(keys, {
    group: true,
    collapsed: new Set(),
    rowsFor,
  }) as GridItem[];
  // The pre-ED-27 algorithm: walk every stop.
  const reference = (items: GridItem[], pos: FocusPos | null, delta: number | 'first' | 'last') => {
    const stops = focusStops(items);
    if (!stops.length) return null;
    if (delta === 'first') return stops[0];
    if (delta === 'last') return stops[stops.length - 1];
    const i = pos ? stops.findIndex((s) => samePos(s, pos)) : -1;
    if (i < 0) return stops[0];
    return stops[Math.max(0, Math.min(stops.length - 1, i + delta))];
  };

  it('moveFocus matches walking every stop, for every stop and delta', () => {
    const big = buildGridItems(
      Array.from({ length: 60 }, (_, i) => ({ id: `k${i}`, namespace: `ns${i % 4}` })),
      {
        group: true,
        collapsed: new Set(['ns2']),
        rowsFor: (k) => rows(['en', 'nl', 'de'].slice(0, 1 + (Number(k.id.slice(1)) % 3))),
      },
    ) as GridItem[];
    const stops = focusStops(big);
    expect(stopCount(big)).toBe(stops.length);
    for (const pos of [...stops, null, { type: 'cell', keyId: 'zz', lang: 'en' } as FocusPos]) {
      for (const d of [-25, -10, -1, 0, 1, 10, 25, 'first', 'last'] as const) {
        expect(moveFocus(big, pos, d)).toEqual(reference(big, pos, d));
      }
    }
  });

  it('finds stops and items in O(1), including misses', () => {
    expect(firstStop(grouped)).toEqual({ type: 'group', name: 'app' });
    expect(firstStop([])).toBeNull();
    expect(stopCount([])).toBe(0);
    expect(moveFocus([], null, 1)).toBeNull();
    expect(hasStop(grouped, { type: 'cell', keyId: 'a', lang: 'nl' })).toBe(true);
    expect(hasStop(grouped, { type: 'cell', keyId: 'b', lang: 'nl' })).toBe(false);
    expect(hasStop(grouped, { type: 'group', name: 'nope' })).toBe(false);
    expect(hasStop(grouped, null)).toBe(false);
    expect(itemIndexForPos(grouped, { type: 'cell', keyId: 'zz', lang: 'en' })).toBe(-1);
  });

  it('enterTarget nextRow skips group rows and ends at the last cell', () => {
    expect(enterTarget(grouped, { type: 'cell', keyId: 'b', lang: 'en' }, 'nextRow')).toEqual({
      type: 'cell',
      keyId: 'a',
      lang: 'en',
    });
    expect(enterTarget(grouped, { type: 'cell', keyId: 'c', lang: 'nl' }, 'nextRow')).toBeNull();
    expect(enterTarget(grouped, { type: 'cell', keyId: 'b', lang: 'nl' }, 'nextRow')).toBeNull();
  });

  it('withKeyRows replaces one key only when its rows differ', () => {
    expect(withKeyRows(grouped, null, () => rows(['en']))).toBe(grouped);
    expect(withKeyRows(grouped, 'zz', () => rows(['en']))).toBe(grouped);
    expect(withKeyRows(grouped, 'a', () => rows(['en', 'nl']))).toBe(grouped);
    const kinds = withKeyRows(grouped, 'a', () => [
      { lang: 'en', kind: 'source' },
      { lang: 'nl', kind: 'outside' },
    ]);
    expect(kinds).not.toBe(grouped);
    const more = withKeyRows(grouped, 'a', () => rows(['en', 'nl', 'de']));
    expect(more.filter((it, i) => it !== grouped[i])).toHaveLength(1);
    expect(hasStop(more, { type: 'cell', keyId: 'a', lang: 'de' })).toBe(true);
    expect(hasStop(grouped, { type: 'cell', keyId: 'a', lang: 'de' })).toBe(false);
  });
});
