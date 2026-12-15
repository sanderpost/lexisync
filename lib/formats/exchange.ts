import {
  FormatParseError,
  UnknownFormatError,
  type FormatEntry,
  type FormatWarning,
} from './types';
import { getFormat, parse, serialize } from './index';

/** language → namespace → key → value. The nested catalog the download API already builds. */
export type NestedCatalog = Record<string, Record<string, Record<string, string>>>;

/** CSV, XLSX and xcstrings hold every language in one file. The others are one file per language. */
const MULTI_LANGUAGE = new Set(['csv', 'xlsx', 'xcstrings']);

function encoded(output: string | Uint8Array): { encoding: 'utf-8' | 'base64'; content: string } {
  if (output instanceof Uint8Array) {
    return { encoding: 'base64', content: Buffer.from(output).toString('base64') };
  }
  return { encoding: 'utf-8', content: output };
}

export function catalogToEntries(catalog: NestedCatalog): FormatEntry[] {
  const entries: FormatEntry[] = [];
  for (const [language, namespaces] of Object.entries(catalog)) {
    for (const [namespace, keys] of Object.entries(namespaces)) {
      for (const [key, value] of Object.entries(keys)) {
        if (typeof value !== 'string') continue;
        entries.push({ namespace, key, value, language });
      }
    }
  }
  return entries;
}

export type FormatFile = {
  language: string | null;
  filename: string;
  contentType: string;
  encoding: 'utf-8' | 'base64';
  content: string;
  warnings: FormatWarning[];
};

export function renderFormatDownload(
  formatId: string,
  catalog: NestedCatalog,
  options?: { sourceLanguage?: string },
):
  | {
      files: FormatFile[];
      locales: Record<string, Record<string, string>>;
      warnings: FormatWarning[];
    }
  | { error: string } {
  const format = getFormat(formatId);
  if (!format) return { error: `Unknown format "${formatId}".` };
  const entries = catalogToEntries(catalog);
  const locales = localesFromEntries(entries);
  const extension = format.extensions[0];
  const warnings: FormatWarning[] = [];

  if (MULTI_LANGUAGE.has(formatId)) {
    const rendered = serialize(formatId, entries, { sourceLanguage: options?.sourceLanguage });
    warnings.push(...rendered.warnings);
    const body = encoded(rendered.output);
    const languages = Object.keys(catalog);
    return {
      files: [
        {
          language: languages.length === 1 ? languages[0] : null,
          filename: `catalog.${extension}`,
          contentType: format.mediaType,
          encoding: body.encoding,
          content: body.content,
          warnings: rendered.warnings,
        },
      ],
      locales,
      warnings,
    };
  }

  const byLanguage = new Map<string, FormatEntry[]>();
  for (const language of Object.keys(catalog)) byLanguage.set(language, []);
  for (const entry of entries) {
    const language = entry.language || 'en';
    const list = byLanguage.get(language) ?? [];
    list.push(entry);
    byLanguage.set(language, list);
  }
  if (byLanguage.size === 0) byLanguage.set('en', []);
  const files: FormatFile[] = [];
  for (const language of [...byLanguage.keys()].sort()) {
    const rendered = serialize(formatId, byLanguage.get(language) ?? [], {
      language,
      sourceLanguage: options?.sourceLanguage,
    });
    warnings.push(...rendered.warnings);
    const body = encoded(rendered.output);
    files.push({
      language,
      filename: `${language}.${extension}`,
      contentType: format.mediaType,
      encoding: body.encoding,
      content: body.content,
      warnings: rendered.warnings,
    });
  }
  return { files, locales, warnings };
}

function localesFromEntries(
  entries: readonly FormatEntry[],
): Record<string, Record<string, string>> {
  const locales: Record<string, Record<string, string>> = {};
  for (const entry of entries) {
    const language = entry.language || 'en';
    const key =
      entry.namespace && entry.namespace !== 'default'
        ? `${entry.namespace}.${entry.key}`
        : entry.key;
    (locales[language] ??= {})[key] = entry.value;
  }
  return locales;
}

export type SyncRow = {
  namespace: string;
  identifier: string;
  languageCode: string;
  value: string;
};

/** Parse an uploaded file into sync rows. Rows for another language are warnings, not writes. */
export function syncEntriesFromFile(input: {
  format: string;
  raw: string;
  encoding?: string;
  languageCode: string;
  namespace?: string;
}):
  | { entries: SyncRow[]; warnings: FormatWarning[]; locale: Record<string, string> }
  | { error: string } {
  if (!input.raw && input.raw !== '') return { error: 'raw file contents are required' };
  const bytes =
    input.encoding === 'base64' || input.format === 'xlsx'
      ? Buffer.from(input.raw, 'base64')
      : input.raw;
  let parsed;
  try {
    parsed = parse(input.format, bytes, {
      language: input.languageCode,
      namespace: input.namespace,
    });
  } catch (error) {
    if (error instanceof FormatParseError || error instanceof UnknownFormatError) {
      return { error: error.message };
    }
    throw error;
  }
  const warnings = [...parsed.warnings];
  const entries: SyncRow[] = [];
  const locale: Record<string, string> = {};
  for (const entry of parsed.entries) {
    const languageCode = entry.language || input.languageCode;
    if (entry.language && entry.language !== input.languageCode) {
      warnings.push({
        code: 'mixed_languages',
        message: `Entry ${entry.namespace}:${entry.key} is ${entry.language}, not ${input.languageCode}, so it was not synced: ${entry.value}`,
        path: `${entry.namespace}:${entry.key}`,
      });
      continue;
    }
    const namespace = entry.namespace || 'default';
    entries.push({ namespace, identifier: entry.key, languageCode, value: entry.value });
    const key = namespace === 'default' ? entry.key : `${namespace}.${entry.key}`;
    locale[key] = entry.value;
  }
  return { entries, warnings, locale };
}
