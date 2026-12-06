import { describe, expect, it } from 'vitest';
import {
  createPresence,
  decodeCursor,
  encodeCursor,
  initials,
  mergeDeferred,
  parseEditing,
  planMerge,
  presenceByCell,
  type CellChange,
} from './live';

const meta = (o: Record<string, unknown> = {}) => ({
  origin: 'human',
  stale: false,
  reviewStatus: 'unreviewed',
  contentStatus: 'active',
  currentRevisionId: 'r1',
  basedOnSourceRevisionId: null,
  ...o,
});
const ch = (keyId: string, lang: string, value: string, m = {}): CellChange => ({
  keyId,
  lang,
  value,
  meta: meta(m),
});

describe('live updates (ED-19)', () => {
  it('cursor and editing params', () => {
    const at = new Date('2026-12-06T13:00:00.000Z');
    expect(encodeCursor({ at, id: 't9' })).toBe('2026-12-06T13:00:00.000Z|t9');
    expect(decodeCursor('2026-12-06T13:00:00.000Z|t9')).toEqual({ at, id: 't9' });
    expect(decodeCursor('2026-12-06T13:00:00.000Z')).toEqual({ at, id: '' });
    expect(decodeCursor('nonsense|x')).toBeNull();
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor(null)).toBeNull();
    expect(parseEditing('k1:nl')).toEqual({ keyId: 'k1', lang: 'nl' });
    expect(parseEditing('k:1:pt-BR')).toEqual({ keyId: 'k:1', lang: 'pt-BR' });
    for (const bad of [null, '', ':nl', 'k1:', 'k1', 'x'.repeat(301) + ':nl']) {
      expect(parseEditing(bad)).toBeNull();
    }
  });

  it('initials', () => {
    expect(initials('Ilse de Vries')).toBe('ID');
    expect(initials('sander.post@example.com')).toBe('SP');
    expect(initials('ilse@example.com')).toBe('IL');
    expect(initials('')).toBe('?');
  });

  it('presence: per tab, TTL, others only, one per user and cell', () => {
    const p = createPresence(1000);
    p.set('p1', 'tabA', { userId: 'u1', name: 'Me', keyId: 'k1', lang: 'nl' }, 0);
    p.set('p1', 'tabB', { userId: 'u2', name: 'Ilse', keyId: 'k1', lang: 'nl' }, 0);
    p.set('p1', 'tabC', { userId: 'u2', name: 'Ilse', keyId: 'k1', lang: 'nl' }, 100);
    p.set('p2', 'tabD', { userId: 'u3', name: 'Bob', keyId: 'k9', lang: 'de' }, 100);
    expect(p.list('p1', 500, 'u1')).toEqual([
      { userId: 'u2', name: 'Ilse', keyId: 'k1', lang: 'nl' },
    ]);
    expect(p.list('p1', 500, null)).toHaveLength(2);
    p.set('p1', 'tabB', null, 600);
    expect(p.list('p1', 600, 'u1')).toHaveLength(1);
    // Expired entries are swept.
    expect(p.list('p1', 1101, 'u1')).toEqual([]);
    expect(p.size()).toBe(0);
    expect(
      presenceByCell([
        { userId: 'u2', name: 'I', keyId: 'k1', lang: 'nl' },
        { userId: 'u3', name: 'B', keyId: 'k1', lang: 'nl' },
        { userId: 'u3', name: 'B', keyId: 'k2', lang: 'de' },
      ]),
    ).toEqual({
      'k1:nl': [
        { userId: 'u2', name: 'I', keyId: 'k1', lang: 'nl' },
        { userId: 'u3', name: 'B', keyId: 'k1', lang: 'nl' },
      ],
      'k2:de': [{ userId: 'u3', name: 'B', keyId: 'k2', lang: 'de' }],
    });
  });

  it('planMerge: applies, defers the edited / saving cell, drops unknown, unchanged and older', () => {
    const loaded: Record<string, { value: string; meta?: any } | undefined> = {
      'k1:nl': { value: 'Oud', meta: meta() },
      'k1:de': { value: 'Alt', meta: meta() },
      'k2:nl': { value: 'Same', meta: meta() },
      'k3:nl': { value: 'Mine', meta: meta() },
      'k4:nl': { value: 'X', meta: meta() },
    };
    const keys = new Set(['k1', 'k2', 'k3', 'k4', 'k5']);
    const plan = planMerge(
      [
        { change: ch('k1', 'nl', 'Nieuw'), fetchedAt: 100 },
        { change: ch('k1', 'de', 'Neu'), fetchedAt: 100 },
        { change: ch('k2', 'nl', 'Same'), fetchedAt: 100 },
        { change: ch('k2', 'nl', 'Same', { stale: true }), fetchedAt: 100 },
        { change: ch('k3', 'nl', 'Theirs'), fetchedAt: 100 },
        { change: ch('k4', 'nl', 'Y'), fetchedAt: 100 },
        { change: ch('k5', 'fr', 'Nouveau'), fetchedAt: 100 },
        { change: ch('zz', 'nl', 'unknown key'), fetchedAt: 100 },
      ],
      {
        loaded: (k, l) => (keys.has(k) ? loaded[`${k}:${l}`] : null),
        blocked: (id) => id === 'k1:de',
        savedAt: (id) => (id === 'k3:nl' ? 150 : id === 'k4:nl' ? 50 : undefined),
      },
    );
    expect(plan.apply.map((c) => `${c.keyId}:${c.lang}=${c.value}`)).toEqual([
      'k1:nl=Nieuw',
      'k2:nl=Same',
      'k4:nl=Y',
      'k5:fr=Nouveau',
    ]);
    expect(plan.apply[1].meta.stale).toBe(true);
    expect(plan.defer.map((d) => d.change.value)).toEqual(['Neu']);
    // A loaded cell without meta compares as nulls.
    const noMeta = planMerge(
      [{ change: ch('k1', 'nl', 'A', { currentRevisionId: null }), fetchedAt: 1 }],
      {
        loaded: () => ({ value: 'A' }),
        blocked: () => false,
        savedAt: () => undefined,
      },
    );
    expect(noMeta.apply).toHaveLength(1);
  });

  it('mergeDeferred keeps the newest change per cell', () => {
    const a = { change: ch('k1', 'nl', 'A'), fetchedAt: 1 };
    const b = { change: ch('k1', 'nl', 'B'), fetchedAt: 2 };
    const c = { change: ch('k2', 'nl', 'C'), fetchedAt: 2 };
    expect(mergeDeferred([a], [b, c])).toEqual([b, c]);
  });
});
