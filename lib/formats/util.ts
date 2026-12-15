import { DEFAULT_NAMESPACE, type FormatEntry, type FormatWarning } from './types';

export function warn(warnings: FormatWarning[], code: string, message: string, path?: string) {
  warnings.push(path === undefined ? { code, message } : { code, message, path });
}

export function asText(input: string | Uint8Array): string {
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value) || value instanceof Date || ArrayBuffer.isView(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const UNSAFE_KEY = new Set(['__proto__', 'prototype', 'constructor']);

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEY.has(key);
}

/** Short text for a warning. Long values keep a counted tail so the cut is visible. */
export function snippet(value: unknown): string {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (typeof text !== 'string') return String(value);
    if (text.length <= 500) return text;
    return `${text.slice(0, 500)}… (${text.length - 500} more characters)`;
  } catch {
    return '[unserializable value]';
  }
}

/**
 * Keep entries for one language. Entries that name another language are
 * reported with their text and left out of a single-language file.
 */
export function forSingleLanguage(
  entries: readonly FormatEntry[],
  language: string | undefined,
  warnings: FormatWarning[],
): FormatEntry[] {
  const first = entries.find((entry) => entry.language);
  if (!first?.language) return [...entries];
  const chosen = language || first.language;
  const kept: FormatEntry[] = [];
  for (const entry of entries) {
    if (entry.language && entry.language !== chosen) {
      warn(
        warnings,
        'mixed_languages',
        `Entry ${entry.namespace}:${entry.key} is ${entry.language}, not ${chosen}, so it is not in this file: ${snippet(entry.value)}`,
        `${entry.namespace}:${entry.key}`,
      );
      continue;
    }
    kept.push(entry);
  }
  return kept;
}

export function dedupeEntries(
  entries: readonly FormatEntry[],
  warnings: FormatWarning[],
  includeLanguage = false,
): FormatEntry[] {
  const seen = new Map<string, FormatEntry>();
  const out: FormatEntry[] = [];
  for (const entry of entries) {
    const id = `${includeLanguage ? (entry.language ?? '') : ''}\0${entry.namespace}\0${entry.key}`;
    const prev = seen.get(id);
    if (prev) {
      warn(
        warnings,
        'duplicate_key',
        `Duplicate ${entry.namespace}:${entry.key} dropped ${snippet(entry.value)}; kept ${snippet(prev.value)}`,
        `${entry.namespace}:${entry.key}`,
      );
      continue;
    }
    seen.set(id, entry);
    out.push(entry);
  }
  return out;
}

export function noteDroppedSource(entry: FormatEntry, warnings: FormatWarning[], path: string) {
  if (!entry.source) return;
  warn(
    warnings,
    'source_not_preserved',
    `Source text is not stored in this format: ${snippet(entry.source)}`,
    path,
  );
}

export function noteDroppedComment(entry: FormatEntry, warnings: FormatWarning[], path: string) {
  if (!entry.comment) return;
  warn(
    warnings,
    'comment_not_preserved',
    `Comment is not stored in this format: ${snippet(entry.comment)}`,
    path,
  );
}

export function entryPath(entry: Pick<FormatEntry, 'namespace' | 'key'>): string {
  return `${entry.namespace || DEFAULT_NAMESPACE}:${entry.key}`;
}
