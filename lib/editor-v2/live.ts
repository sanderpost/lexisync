/**
 * Editor v2 live updates and presence (ED-19). Pure.
 *
 * Changes: the editor polls GET /api/catalog/changes?since=<cursor> every
 * 15 s. The cursor is (updatedAt, id) of the last row returned; the server
 * only returns rows older than a short settle window so a write that commits
 * a moment after its timestamp is not skipped.
 *
 * Presence: who is editing which language row, kept in server memory with a
 * TTL (no database). Best effort: on a multi-instance deployment a user only
 * sees others served by the same instance.
 */
export const LIVE_POLL_MS = 15_000;
export const CHANGES_LIMIT = 500;
/** Rows newer than this are left for the next poll (late commits). */
export const SETTLE_MS = 2_000;
export const PRESENCE_TTL_MS = 40_000;

export type CellMetaOut = {
  origin: string;
  stale: boolean;
  reviewStatus: string;
  contentStatus: string;
  currentRevisionId: string | null;
  basedOnSourceRevisionId: string | null;
};

export type CellChange = { keyId: string; lang: string; value: string; meta: CellMetaOut };

export type PresenceEntry = {
  userId: string;
  name: string;
  keyId: string;
  lang: string;
};

export const cellId = (keyId: string, lang: string) => `${keyId}:${lang}`;

export type Cursor = { at: Date; id: string };

export function encodeCursor(c: Cursor): string {
  return `${c.at.toISOString()}|${c.id}`;
}

/** null for a missing or malformed cursor (the caller starts from "now"). */
export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  const i = raw.indexOf('|');
  const at = new Date(i < 0 ? raw : raw.slice(0, i));
  if (Number.isNaN(at.getTime())) return null;
  return { at, id: i < 0 ? '' : raw.slice(i + 1) };
}

/** `keyId:lang` → the cell someone edits; null when absent or malformed. */
export function parseEditing(
  raw: string | null | undefined,
): { keyId: string; lang: string } | null {
  if (!raw) return null;
  const i = raw.lastIndexOf(':');
  if (i <= 0 || i === raw.length - 1 || raw.length > 300) return null;
  return { keyId: raw.slice(0, i), lang: raw.slice(i + 1) };
}

/** Up to two initials from a name, or from the e-mail's local part. */
export function initials(name: string): string {
  const base = name.includes('@') ? name.split('@')[0] : name;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2);
  return s.toUpperCase();
}

type Held = PresenceEntry & { projectId: string; at: number };

/** In-memory presence: one entry per (project, browser tab). */
export function createPresence(ttlMs = PRESENCE_TTL_MS) {
  const map = new Map<string, Held>();
  const sweep = (now: number) => {
    for (const [k, v] of map) if (now - v.at > ttlMs) map.delete(k);
  };
  return {
    /** Sets (entry) or clears (null) this tab's presence. */
    set(projectId: string, clientId: string, entry: PresenceEntry | null, now: number) {
      sweep(now);
      const k = `${projectId}\u0000${clientId}`;
      if (entry) map.set(k, { ...entry, projectId, at: now });
      else map.delete(k);
    },
    /** Others editing in this project (one per user and cell). */
    list(projectId: string, now: number, exceptUserId: string | null): PresenceEntry[] {
      sweep(now);
      const seen = new Set<string>();
      const out: PresenceEntry[] = [];
      for (const v of map.values()) {
        if (v.projectId !== projectId || v.userId === exceptUserId) continue;
        const k = `${v.userId}|${v.keyId}|${v.lang}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ userId: v.userId, name: v.name, keyId: v.keyId, lang: v.lang });
      }
      return out;
    },
    size: () => map.size,
  };
}

/** Presence grouped per cell for the grid. */
export function presenceByCell(list: PresenceEntry[]): Record<string, PresenceEntry[]> {
  const out: Record<string, PresenceEntry[]> = {};
  for (const p of list) (out[cellId(p.keyId, p.lang)] ??= []).push(p);
  return out;
}

export type LoadedCell = { value: string; meta?: Partial<CellMetaOut> } | undefined;

/**
 * Which changes to apply now and which to hold back.
 * - Unknown keys (not loaded) are dropped.
 * - Unchanged cells (same value and meta) are dropped.
 * - A cell being edited, or with a save in flight, is deferred (A's input
 *   wins locally; a later save meets the server's conflict check).
 * - A change fetched before this tab's own last save of that cell is
 *   dropped (it is older than what we have).
 */
export function planMerge(
  changes: { change: CellChange; fetchedAt: number }[],
  ctx: {
    loaded: (keyId: string, lang: string) => LoadedCell | null;
    blocked: (id: string) => boolean;
    savedAt: (id: string) => number | undefined;
  },
): { apply: CellChange[]; defer: { change: CellChange; fetchedAt: number }[] } {
  const apply: CellChange[] = [];
  const defer: { change: CellChange; fetchedAt: number }[] = [];
  for (const item of changes) {
    const { change: c, fetchedAt } = item;
    const cur = ctx.loaded(c.keyId, c.lang);
    if (cur === null) continue;
    const id = cellId(c.keyId, c.lang);
    const saved = ctx.savedAt(id);
    if (saved !== undefined && saved >= fetchedAt) continue;
    if (cur && cur.value === c.value && sameMeta(cur.meta, c.meta)) continue;
    if (ctx.blocked(id)) defer.push(item);
    else apply.push(c);
  }
  return { apply, defer };
}

const META_KEYS: (keyof CellMetaOut)[] = [
  'origin',
  'stale',
  'reviewStatus',
  'contentStatus',
  'currentRevisionId',
  'basedOnSourceRevisionId',
];

function sameMeta(a: Partial<CellMetaOut> | undefined, b: CellMetaOut): boolean {
  return META_KEYS.every((k) => (a?.[k] ?? null) === (b[k] ?? null));
}

/** Newest entry per cell wins (a later poll replaces a deferred change). */
export function mergeDeferred<T extends { change: CellChange }>(prev: T[], next: T[]): T[] {
  const m = new Map<string, T>();
  for (const x of [...prev, ...next]) m.set(cellId(x.change.keyId, x.change.lang), x);
  return [...m.values()];
}
