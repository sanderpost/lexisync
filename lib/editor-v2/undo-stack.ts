/**
 * ED-8 conflict + undo helpers (pure). The shell keeps the stack per
 * session; an undo writes the previous value as a new revision.
 */
export const UNDO_LIMIT = 50;

export type UndoEntry = {
  keyId: string;
  lang: string;
  namespace: string;
  identifier: string;
  previous: string;
  previousStatus: 'active' | 'draft';
  /** The revision this save created: the undo's baseRevisionId. */
  revisionId: string | null;
};

export function pushUndo(stack: UndoEntry[], entry: UndoEntry, limit = UNDO_LIMIT): UndoEntry[] {
  return [...stack, entry].slice(-limit);
}

export function popUndo(stack: UndoEntry[]): { entry: UndoEntry; rest: UndoEntry[] } | null {
  if (!stack.length) return null;
  return { entry: stack[stack.length - 1], rest: stack.slice(0, -1) };
}

export type SaveConflict = { conflict: true; theirs: string; author: string | null };

export type ConflictBody = {
  value: string;
  revisionId: string | null;
  authorEmail: string | null;
};

/** The `current` part of a 409 body, or null when it is not one. */
export function parseConflict(body: unknown): ConflictBody | null {
  const c = (body as { current?: Partial<ConflictBody> } | null)?.current;
  if (!c || typeof c.value !== 'string') return null;
  return {
    value: c.value,
    revisionId: typeof c.revisionId === 'string' ? c.revisionId : null,
    authorEmail: typeof c.authorEmail === 'string' ? c.authorEmail : null,
  };
}

/** Samenvoegen: both versions in one editor, mine first. */
export function mergeText(mine: string, theirs: string): string {
  if (mine === theirs || !theirs) return mine;
  if (!mine) return theirs;
  return `${mine}\n${theirs}`;
}
