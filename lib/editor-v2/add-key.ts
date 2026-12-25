/**
 * ED-21: "Key toevoegen" in Editor v2 — form validation into the
 * POST /api/catalog body (key, namespace, description, maxLength) plus the
 * optional source value, which is saved through the normal write path so it
 * gets a revision like any other edit.
 */
import { DESCRIPTION_MAX, MAX_LENGTH_LIMIT } from '../key-metadata';

export type AddKeyForm = {
  identifier: string;
  namespace: string;
  description: string;
  maxLength: string;
  source: string;
};

export type AddKeyField = 'identifier' | 'namespace' | 'description' | 'maxLength';

export type AddKeyRequest = {
  identifier: string;
  namespace: string;
  description?: string;
  maxLength?: number;
};

export type AddKeyCheck =
  | { ok: true; body: AddKeyRequest; source: string }
  | { ok: false; field: AddKeyField; error: AddKeyError };

export type AddKeyError =
  | 'identifierRequired'
  | 'identifierSpaces'
  | 'namespaceInvalid'
  | 'descriptionTooLong'
  | 'maxLengthInvalid';

export function emptyAddKeyForm(namespace: string): AddKeyForm {
  return { identifier: '', namespace, description: '', maxLength: '', source: '' };
}

export function validateAddKey(form: AddKeyForm): AddKeyCheck {
  const identifier = form.identifier.trim();
  if (!identifier) return { ok: false, field: 'identifier', error: 'identifierRequired' };
  if (/\s/.test(identifier)) return { ok: false, field: 'identifier', error: 'identifierSpaces' };
  const namespace = form.namespace.trim() || 'common';
  if (/[\s/]/.test(namespace)) return { ok: false, field: 'namespace', error: 'namespaceInvalid' };
  const description = form.description.trim();
  if (description.length > DESCRIPTION_MAX)
    return { ok: false, field: 'description', error: 'descriptionTooLong' };
  const rawMax = form.maxLength.trim();
  let maxLength: number | undefined;
  if (rawMax) {
    maxLength = Number(rawMax);
    if (!/^\d+$/.test(rawMax) || maxLength < 1 || maxLength > MAX_LENGTH_LIMIT)
      return { ok: false, field: 'maxLength', error: 'maxLengthInvalid' };
  }
  return {
    ok: true,
    body: {
      identifier,
      namespace,
      ...(description ? { description } : {}),
      ...(maxLength !== undefined ? { maxLength } : {}),
    },
    source: form.source,
  };
}

/**
 * Which row to focus after creating a key: the first visible target when a
 * source value was given (ready to translate), otherwise the source row (or
 * the first target when the source row is hidden).
 */
export function focusLangAfterAdd(opts: {
  hasSource: boolean;
  source: string;
  visibleTargets: string[];
  showSource: boolean;
}): string {
  const target = opts.visibleTargets[0];
  if (target && (opts.hasSource || !opts.showSource)) return target;
  return opts.source;
}

/** Sort keys as the catalog API does: identifier, then id. */
export function compareCatalogKeys(
  a: { id: string; identifier?: string },
  b: { id: string; identifier?: string },
): number {
  const ia = a.identifier ?? '';
  const ib = b.identifier ?? '';
  return ia.localeCompare(ib) || a.id.localeCompare(b.id);
}

/**
 * Insert a newly created key at its sorted position within its namespace
 * (ED-21b). A new namespace is inserted in name order. No-op when the id is
 * already in the list (e.g. a reload already returned it).
 */
export function insertKeySorted<T extends { id: string; identifier?: string; namespace?: string }>(
  keys: T[],
  key: T,
): T[] {
  if (keys.some((k) => k.id === key.id)) return keys;
  const ns = key.namespace ?? '';
  const same = keys.map((k, i) => ({ k, i })).filter(({ k }) => (k.namespace ?? '') === ns);
  if (same.length) {
    const after = same.find(({ k }) => compareCatalogKeys(k, key) > 0);
    const i = after ? after.i : same[same.length - 1].i + 1;
    return [...keys.slice(0, i), key, ...keys.slice(i)];
  }
  const i = keys.findIndex((k) => (k.namespace ?? '').localeCompare(ns) > 0);
  return i < 0 ? [...keys, key] : [...keys.slice(0, i), key, ...keys.slice(i)];
}

/** Bump a namespace's key count, or insert the namespace in name order. */
export function bumpNamespaceSummary(
  summary: { name: string; keyCount: number }[],
  namespace: string,
  delta = 1,
): { name: string; keyCount: number }[] {
  const i = summary.findIndex((n) => n.name === namespace);
  if (i >= 0) {
    return summary.map((n, j) => (j === i ? { ...n, keyCount: n.keyCount + delta } : n));
  }
  const row = { name: namespace, keyCount: delta };
  const j = summary.findIndex((n) => n.name.localeCompare(namespace) > 0);
  return j < 0 ? [...summary, row] : [...summary.slice(0, j), row, ...summary.slice(j)];
}

export type AddKeyViewState = {
  q: string;
  namespace: string;
  status: string | null;
  flags: readonly string[];
  filterLang: string;
  sourceLang: string;
  hasSource: boolean;
};

/**
 * Whether the current catalog query would hide a just-created key, and how
 * to relax it so the key stays visible (clear search, switch namespace
 * filter, drop status/flags that a new key cannot match).
 *
 * A new key has no target values: it is "untranslated" for a target language
 * and "reviewed" for the source language when a source value was saved.
 * Flags (stale, issues, …) never match a brand-new key.
 */
export function addKeyFilterAdjustments(
  key: { identifier: string; namespace: string },
  view: AddKeyViewState,
) {
  const q = view.q.trim();
  const clearSearch = q.length > 0 && !key.identifier.toLowerCase().includes(q.toLowerCase());
  const namespace =
    view.namespace && view.namespace !== key.namespace ? key.namespace : view.namespace;
  const status = view.status && view.status !== 'all' ? view.status : null;
  const isSourceRow = !!view.filterLang && view.filterLang === view.sourceLang;
  const rowStatus = isSourceRow && view.hasSource ? 'reviewed' : 'untranslated';
  // UX-02: `incomplete` matches a new untranslated target row.
  const matches = status === rowStatus || (status === 'incomplete' && rowStatus === 'untranslated');
  const clearStatus = !!status && !matches;
  const clearFlags = view.flags.length > 0;
  return { clearSearch, namespace, clearStatus, clearFlags };
}

export function addKeyNeedsFilterChange(
  adj: ReturnType<typeof addKeyFilterAdjustments>,
  view: Pick<AddKeyViewState, 'q' | 'namespace'>,
): boolean {
  return adj.clearSearch || adj.clearStatus || adj.clearFlags || adj.namespace !== view.namespace;
}
