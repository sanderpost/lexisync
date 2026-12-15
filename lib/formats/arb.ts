import {
  DEFAULT_NAMESPACE,
  FormatParseError,
  type FormatAdapter,
  type FormatEntry,
  type FormatOptions,
  type FormatWarning,
} from './types';
import { isPluralCategory, type PluralCategory } from './plurals';
import {
  asText,
  dedupeEntries,
  entryPath,
  forSingleLanguage,
  isPlainObject,
  noteDroppedSource,
  snippet,
  warn,
} from './util';

function namespaced(key: string, fallback: string): { namespace: string; key: string } {
  const colon = key.indexOf(':');
  if (colon <= 0 || colon === key.length - 1) return { namespace: fallback, key };
  return { namespace: key.slice(0, colon), key: key.slice(colon + 1) };
}

function splitIcuPlural(value: string): Partial<Record<PluralCategory | string, string>> | null {
  const match = /^\{[^{}]+,\s*plural\s*,\s*([\s\S]*)\}$/.exec(value.trim());
  if (!match) return null;
  const body = match[1];
  const forms: Record<string, string> = {};
  let i = 0;
  while (i < body.length) {
    while (body[i] === ' ' || body[i] === '\n') i += 1;
    if (i >= body.length) break;
    const name = /^([#=A-Za-z0-9]+)\s*\{/.exec(body.slice(i));
    if (!name) return null;
    i += name[0].length;
    let depth = 1;
    const start = i;
    while (i < body.length && depth > 0) {
      if (body[i] === '{') depth += 1;
      else if (body[i] === '}') depth -= 1;
      if (depth > 0) i += 1;
    }
    if (depth !== 0) return null;
    forms[name[1]] = body.slice(start, i);
    i += 1;
  }
  return Object.keys(forms).length ? forms : null;
}

export const arbFormat: FormatAdapter = {
  id: 'arb',
  extensions: ['arb'],
  mediaType: 'application/json',
  parse(input, options) {
    const text = asText(input);
    if (!text.trim()) throw new FormatParseError('arb', 'The ARB document is empty.');
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new FormatParseError('arb', error instanceof Error ? error.message : 'Invalid JSON');
    }
    if (!isPlainObject(value))
      throw new FormatParseError('arb', 'The ARB document must be an object.');
    const warnings: FormatWarning[] = [];
    const entries: FormatEntry[] = [];
    const namespace = options?.namespace || DEFAULT_NAMESPACE;
    for (const [key, raw] of Object.entries(value)) {
      if (key.startsWith('@@')) {
        if (key !== '@@locale') {
          warn(warnings, 'arb_metadata', `${key} is not stored: ${snippet(raw)}`, key);
        }
        continue;
      }
      if (key.startsWith('@')) continue;
      if (typeof raw !== 'string') {
        warn(warnings, 'unsupported_value', `Value of ${key} is not text: ${snippet(raw)}`, key);
        continue;
      }
      const meta = value[`@${key}`];
      let comment: string | undefined;
      if (meta !== undefined) {
        if (!isPlainObject(meta)) {
          warn(
            warnings,
            'arb_metadata',
            `Metadata @${key} is not an object: ${snippet(meta)}`,
            `@${key}`,
          );
        } else {
          if (typeof meta.description === 'string') comment = meta.description;
          const extra = Object.fromEntries(
            Object.entries(meta).filter(([name]) => name !== 'description'),
          );
          if (Object.keys(extra).length) {
            warn(
              warnings,
              'arb_metadata',
              `Metadata of ${key} besides description is not stored: ${snippet(extra)}`,
              `@${key}`,
            );
          }
        }
      }
      const named = namespaced(key, namespace);
      const icu = splitIcuPlural(raw);
      if (!icu) {
        if (raw.includes(', plural,')) {
          warn(
            warnings,
            'icu_plural',
            `Plural message ${key} could not be split, so it is stored as one string: ${snippet(raw)}`,
            key,
          );
        }
        entries.push({
          namespace: named.namespace,
          key: named.key,
          value: raw,
          ...(comment ? { comment } : {}),
        });
        continue;
      }
      warn(
        warnings,
        'icu_plural_expanded',
        `Plural message ${key} was split into suffix keys: ${snippet(raw)}`,
        key,
      );
      for (const [form, textValue] of Object.entries(icu)) {
        if (!isPluralCategory(form)) {
          warn(
            warnings,
            'unknown_quantity',
            `Plural form "${form}" of ${key} is not a CLDR category: ${snippet(textValue)}`,
            key,
          );
          continue;
        }
        entries.push({
          namespace: named.namespace,
          key: `${named.key}_${form}`,
          value: textValue ?? '',
          ...(comment ? { comment } : {}),
        });
      }
    }
    return { entries, warnings };
  },
  serialize(entries, options) {
    const warnings: FormatWarning[] = [];
    const kept = dedupeEntries(forSingleLanguage(entries, options?.language, warnings), warnings);
    const language = options?.language || 'en';
    const body: Record<string, unknown> = { '@@locale': language };
    const ordered = kept
      .slice()
      .sort((a, b) => a.key.localeCompare(b.key) || a.namespace.localeCompare(b.namespace));
    for (const entry of ordered) {
      const path = entryPath(entry);
      noteDroppedSource(entry, warnings, path);
      if (!entry.key) {
        warn(warnings, 'empty_key', `An entry has an empty key: ${snippet(entry.value)}`, path);
        continue;
      }
      const key =
        entry.namespace && entry.namespace !== DEFAULT_NAMESPACE
          ? `${entry.namespace}:${entry.key}`
          : entry.key;
      if (body[key] !== undefined) {
        warn(warnings, 'duplicate_key', `Duplicate ${key} dropped ${snippet(entry.value)}`, key);
        continue;
      }
      body[key] = entry.value;
      if (entry.comment) body[`@${key}`] = { description: entry.comment };
    }
    const keys = Object.keys(body).sort((a, b) => {
      if (a === '@@locale') return -1;
      if (b === '@@locale') return 1;
      const rank = (name: string) =>
        name.startsWith('@') && !name.startsWith('@@') ? `${name.slice(1)}\0` : name;
      return rank(a).localeCompare(rank(b));
    });
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = body[key];
    return { output: `${JSON.stringify(out, null, 2)}\n`, warnings };
  },
};
