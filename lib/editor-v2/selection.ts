/**
 * Editor v2 selection (ED-11). The unit is a language sub-row: one
 * (key × language) pair, stored as "keyId|lang". Source rows are not
 * selectable (bulk actions only make sense on targets).
 */
import { parseKeyMetadata, TAGS_MAX } from '@/lib/key-metadata';
import { liveChecks } from './live-checks';

export type Pair = { keyId: string; lang: string };

/** Hard cap for one selection / bulk request. */
export const SELECTION_MAX = 5000;

export const pairId = (keyId: string, lang: string) => `${keyId}|${lang}`;

export function parsePairId(id: string): Pair {
  const i = id.lastIndexOf('|');
  return { keyId: id.slice(0, i), lang: id.slice(i + 1) };
}

export function toggleIds(sel: ReadonlySet<string>, ids: string[]): Set<string> {
  const next = new Set(sel);
  const all = ids.length > 0 && ids.every((id) => next.has(id));
  for (const id of ids) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

export function addIds(sel: ReadonlySet<string>, ids: string[]): Set<string> {
  const next = new Set(sel);
  for (const id of ids) next.add(id);
  return next;
}

export function checkState(sel: ReadonlySet<string>, ids: string[]): 'all' | 'some' | 'none' {
  const n = ids.filter((id) => sel.has(id)).length;
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
}

/**
 * Target pairs a key shows under the view: visible targets plus (with
 * showEmpty) hidden languages that are empty. Collapse is ignored: a
 * collapsed key still holds these rows.
 */
export function visiblePairs(
  keys: { id: string; filled: string[] }[],
  opts: { source: string; visible: string[]; hidden: string[]; showEmpty: boolean },
): string[] {
  const out: string[] = [];
  for (const k of keys) {
    const filled = new Set(k.filled);
    for (const lang of opts.visible) if (lang !== opts.source) out.push(pairId(k.id, lang));
    if (opts.showEmpty) {
      for (const lang of opts.hidden) if (!filled.has(lang)) out.push(pairId(k.id, lang));
    }
  }
  return out;
}

/** Drop pairs of languages that are no longer shown (paging/collapse keep them). */
export function pruneSelection(
  sel: ReadonlySet<string>,
  opts: { visible: string[]; hidden: string[]; showEmpty: boolean },
): ReadonlySet<string> {
  const allowed = new Set([...opts.visible, ...(opts.showEmpty ? opts.hidden : [])]);
  const keep = [...sel].filter((id) => allowed.has(parsePairId(id).lang));
  return keep.length === sel.size ? sel : new Set(keep);
}

export function selectionSummary(sel: ReadonlySet<string>): { pairs: number; keys: number } {
  return { pairs: sel.size, keys: new Set([...sel].map((id) => parsePairId(id).keyId)).size };
}

// ─── Bulk requests ───────────────────────────────────────────────────────

export type BulkAction = 'approve' | 'reopen' | 'copySource' | 'clear' | 'tag' | 'ai';
const ACTIONS: BulkAction[] = ['approve', 'reopen', 'copySource', 'clear', 'tag', 'ai'];

export type BulkRequest = { action: BulkAction; pairs: Pair[]; tag?: string };

export function parseBulkRequest(
  body: unknown,
): { ok: true; value: BulkRequest } | { ok: false; error: string } {
  const b = (body ?? {}) as { action?: unknown; pairs?: unknown; tag?: unknown };
  if (!ACTIONS.includes(b.action as BulkAction)) return { ok: false, error: 'unknown action' };
  if (!Array.isArray(b.pairs) || b.pairs.length === 0)
    return { ok: false, error: 'pairs required' };
  if (b.pairs.length > SELECTION_MAX) {
    return { ok: false, error: `at most ${SELECTION_MAX} pairs` };
  }
  const pairs: Pair[] = [];
  const seen = new Set<string>();
  for (const p of b.pairs as { keyId?: unknown; lang?: unknown }[]) {
    if (typeof p?.keyId !== 'string' || typeof p?.lang !== 'string' || !p.keyId || !p.lang) {
      return { ok: false, error: 'invalid pair' };
    }
    const id = pairId(p.keyId, p.lang);
    if (seen.has(id)) continue;
    seen.add(id);
    pairs.push({ keyId: p.keyId, lang: p.lang });
  }
  const action = b.action as BulkAction;
  if (action !== 'tag') return { ok: true, value: { action, pairs } };
  const meta = parseKeyMetadata({ tags: [b.tag] });
  if (!meta.ok || typeof b.tag !== 'string' || meta.value.tags!.length !== 1) {
    return { ok: false, error: meta.ok ? 'tag required' : meta.error };
  }
  return { ok: true, value: { action, pairs, tag: meta.value.tags![0] } };
}

/** Add a tag to a key's tags; null when already present or the key is full. */
export function withTag(tags: string[], tag: string): string[] | null {
  if (tags.includes(tag) || tags.length >= TAGS_MAX) return null;
  return [...tags, tag];
}

export type ApproveRow = {
  keyId: string;
  lang: string;
  value: string | null;
  contentStatus: string | null;
  source: string;
  maxLength: number | null;
};

/**
 * Bulk approve plan: rows with error-level issues are skipped (and counted);
 * so are empty values. Drafts with a value are approvable (BUG-04): approving
 * promotes them to active.
 */
export function planApprove(rows: ApproveRow[]): {
  approve: ApproveRow[];
  skippedErrors: number;
  skippedOther: number;
} {
  const approve: ApproveRow[] = [];
  let skippedErrors = 0;
  let skippedOther = 0;
  for (const r of rows) {
    if (!r.value?.trim()) {
      skippedOther += 1;
      continue;
    }
    const errors = liveChecks({
      source: r.source,
      value: r.value,
      isSource: false,
      maxLength: r.maxLength,
    }).filter((f) => f.severity === 'error');
    if (errors.length) skippedErrors += 1;
    else approve.push(r);
  }
  return { approve, skippedErrors, skippedOther };
}
