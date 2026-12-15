import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
  type SerializeResult,
} from './types';
import { nestedTree, parseNested, plainTree } from './nested';
import {
  asText,
  dedupeEntries,
  forSingleLanguage,
  isPlainObject,
  noteDroppedComment,
  noteDroppedSource,
  snippet,
  warn,
} from './util';

function parseJson(input: string | Uint8Array, format: string): unknown {
  const text = asText(input);
  if (!text.trim()) throw new FormatParseError(format, 'The JSON document is empty.');
  try {
    return JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON';
    throw new FormatParseError(format, message);
  }
}

function coerceFlat(value: unknown, path: string, warnings: FormatWarning[]): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    warn(
      warnings,
      'scalar_coerced',
      `Value at ${path} is ${typeof value}, stored as text: ${snippet(value)}`,
      path,
    );
    return String(value);
  }
  if (value === null) {
    warn(warnings, 'null_value', `Value at ${path} is null, stored as an empty string.`, path);
    return '';
  }
  warn(
    warnings,
    'unsupported_value',
    `Value at ${path} is not a translation: ${snippet(value)}`,
    path,
  );
  return null;
}

export const jsonNested: FormatAdapter = {
  id: 'json-nested',
  extensions: ['json'],
  mediaType: 'application/json',
  parse(input, options) {
    return parseNested(parseJson(input, 'json-nested'), 'json-nested', options);
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const output = `${JSON.stringify(plainTree(nestedTree(entries, warnings, options)), null, 2)}\n`;
    return { output, warnings };
  },
};

export const jsonFlat: FormatAdapter = {
  id: 'json-flat',
  extensions: ['json'],
  mediaType: 'application/json',
  parse(input, options) {
    const value = parseJson(input, 'json-flat');
    if (!isPlainObject(value)) {
      throw new FormatParseError(
        'json-flat',
        'The document must be an object of namespace:key strings.',
      );
    }
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const fallback = options?.namespace || DEFAULT_NAMESPACE;
    for (const [raw, item] of Object.entries(value)) {
      const colon = raw.indexOf(':');
      const namespace = colon === -1 ? fallback : raw.slice(0, colon);
      const key = colon === -1 ? raw : raw.slice(colon + 1);
      if (!key || !namespace) {
        warn(
          warnings,
          'empty_key',
          `Key ${raw} has an empty namespace or key: ${snippet(item)}`,
          raw,
        );
        continue;
      }
      const text = coerceFlat(item, raw, warnings);
      if (text === null) continue;
      entries.push({ namespace, key, value: text });
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    return serializeFlat(entries, options);
  },
};

function serializeFlat(entries: readonly FormatEntry[], options?: FormatOptions): SerializeResult {
  const warnings: FormatWarning[] = [];
  const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
  const out: Record<string, string> = {};
  for (const entry of kept) {
    const path = `${entry.namespace || DEFAULT_NAMESPACE}:${entry.key}`;
    noteDroppedSource(entry, warnings, path);
    noteDroppedComment(entry, warnings, path);
    if (!entry.key) {
      warn(warnings, 'empty_key', `An entry has an empty key: ${snippet(entry.value)}`, path);
      continue;
    }
    out[path] = entry.value;
  }
  const ordered: Record<string, string> = {};
  for (const key of Object.keys(out).sort()) ordered[key] = out[key];
  return { output: `${JSON.stringify(ordered, null, 2)}\n`, warnings };
}
