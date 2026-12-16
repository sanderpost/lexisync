/**
 * P2-04: what an import would change, before anything is written.
 *
 * new      — no translation row yet
 * changed  — the row exists and its value is empty
 * equal    — the stored value is the file value
 * conflict — the row has a different non-empty value, or the file itself
 *            has more than one value for the same key
 *
 * overwrite     writes new, changed and conflict
 * fill_empty    writes new and changed (empty values only)
 * skip          writes new rows only
 */

export const IMPORT_STRATEGIES = ['overwrite', 'fill_empty', 'skip'] as const;
export type ImportStrategy = (typeof IMPORT_STRATEGIES)[number];

export const IMPORT_STATUSES = ['draft', 'active'] as const;
export type ImportContentStatus = (typeof IMPORT_STATUSES)[number];

export type ImportState = 'new' | 'changed' | 'equal' | 'conflict';

export type ImportEntry = {
  namespace: string;
  key: string;
  language: string;
  value: string;
  /** The file has more than one value for this key. */
  fileConflict: boolean;
};

export type ImportWarning = { code: string; message: string };

const LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function isImportStrategy(value: unknown): value is ImportStrategy {
  return typeof value === 'string' && (IMPORT_STRATEGIES as readonly string[]).includes(value);
}

export function isImportStatus(value: unknown): value is ImportContentStatus {
  return typeof value === 'string' && (IMPORT_STATUSES as readonly string[]).includes(value);
}

function cleanNamespace(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > 200 || /[\s/\\]/.test(text) || text.includes('\0')) return null;
  return text;
}

function cleanLanguage(raw: string): string | null {
  const text = raw.trim().replace(/_/g, '-');
  if (!LANG.test(text)) return null;
  const [lang, ...rest] = text.split('-');
  const tail = rest.map((part) => {
    if (/^[A-Za-z]{4}$/.test(part)) return part[0].toUpperCase() + part.slice(1).toLowerCase();
    if (/^[A-Za-z]{2}$/.test(part)) return part.toUpperCase();
    return part;
  });
  return [lang.toLowerCase(), ...tail].join('-');
}

export function classifyImportValue(
  current: string | null,
  incoming: string,
  fileConflict: boolean,
): ImportState {
  if (fileConflict) return 'conflict';
  if (current === null) return 'new';
  if (current === incoming) return 'equal';
  if (current === '') return 'changed';
  return 'conflict';
}

export function strategyApplies(strategy: ImportStrategy, state: ImportState): boolean {
  if (state === 'equal') return false;
  if (strategy === 'overwrite') return true;
  if (strategy === 'fill_empty') return state === 'new' || state === 'changed';
  return state === 'new';
}

export type RawImportRow = {
  namespace?: unknown;
  key?: unknown;
  value?: unknown;
  language?: unknown;
};

/**
 * Validate and collapse rows. Two values for one key become one conflict row
 * (the last value) plus a warning. At most `maxRows` rows.
 */
export function normalizeImportEntries(
  raw: unknown,
  opts: { fallbackLanguage?: string | null; maxRows: number },
): { ok: true; entries: ImportEntry[]; warnings: ImportWarning[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'entries must be a list' };
  if (raw.length > opts.maxRows) {
    return { ok: false, error: `Too many rows (max ${opts.maxRows}).` };
  }
  const fallback = opts.fallbackLanguage ? cleanLanguage(opts.fallbackLanguage) : null;
  if (opts.fallbackLanguage && !fallback) {
    return { ok: false, error: 'language is not a valid language code' };
  }
  const warnings: ImportWarning[] = [];
  const byId = new Map<string, ImportEntry>();
  for (const row of raw as RawImportRow[]) {
    if (!row || typeof row !== 'object')
      return { ok: false, error: 'each entry must be an object' };
    const namespace = cleanNamespace(typeof row.namespace === 'string' ? row.namespace : 'default');
    const key = typeof row.key === 'string' ? row.key : '';
    if (!namespace || !key || key.length > 1024 || key.includes('\0')) {
      return { ok: false, error: 'each entry needs a namespace and a key' };
    }
    if (typeof row.value !== 'string')
      return { ok: false, error: 'each entry needs a string value' };
    const language =
      cleanLanguage(typeof row.language === 'string' ? row.language : '') ?? fallback;
    if (!language) return { ok: false, error: `No language for ${namespace}:${key}` };
    const id = `${namespace}\0${key}\0${language}`;
    const prev = byId.get(id);
    if (prev && prev.value !== row.value) {
      prev.value = row.value;
      prev.fileConflict = true;
      warnings.push({
        code: 'duplicate_key',
        message: `${namespace}:${key} (${language}) has more than one value in the file. The last one is shown.`,
      });
    } else if (!prev) {
      byId.set(id, { namespace, key, language, value: row.value, fileConflict: false });
    }
  }
  return { ok: true, entries: [...byId.values()], warnings };
}

export function countStates(states: readonly ImportState[]): Record<ImportState, number> {
  const counts = { new: 0, changed: 0, equal: 0, conflict: 0 };
  for (const state of states) counts[state] += 1;
  return counts;
}
