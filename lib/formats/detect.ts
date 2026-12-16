import { FormatParseError, UnknownFormatError, type FormatId, type FormatWarning } from './types';
import { parse } from './index';
import { asText } from './util';
import {
  MAX_IMPORT_BYTES,
  MAX_ZIP_FILES,
  ZipReadError,
  isZipBytes,
  readZip,
  type ZipEntry,
} from './zip-safe';

/**
 * P2-04: decide format, language and namespace for an uploaded file.
 * Parsers stay in lib/formats. A zip is unpacked with lib/formats/zip-safe.
 */

export const MAX_IMPORT_ROWS = 20_000;

const ISO639_1 = new Set(
  'aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(
    ' ',
  ),
);

const SKIP_DIRS = new Set([
  'locales',
  'locale',
  'i18n',
  'l10n',
  'lang',
  'langs',
  'translations',
  'resources',
  'src',
  'app',
  'lib',
  'public',
  'static',
  'assets',
  'dist',
  'build',
  'test',
  'tests',
  'values',
]);

const GENERIC_STEMS = new Set([
  'messages',
  'translations',
  'catalog',
  'locale',
  'locales',
  'intl',
  'strings',
  'localizable',
  'infoplist',
  'resources',
  'stringsdict',
]);

export type ParsedEntry = {
  namespace: string;
  key: string;
  value: string;
  language: string | null;
};

export type ParsedFile = {
  filename: string;
  format: FormatId;
  language: string | null;
  namespace: string | null;
  entries: ParsedEntry[];
  warnings: FormatWarning[];
};

export type ParsedUpload = {
  format: FormatId | null;
  language: string | null;
  namespace: string | null;
  files: ParsedFile[];
};

export type DetectLimits = {
  maxBytes?: number;
  maxRows?: number;
  maxZipFiles?: number;
  maxUncompressed?: number;
};

export type DetectFailure = { ok: false; status: 400 | 413 | 415; error: string };

type Limits = Required<DetectLimits>;

function limitsOf(input?: DetectLimits): Limits {
  return {
    maxBytes: input?.maxBytes ?? MAX_IMPORT_BYTES,
    maxRows: input?.maxRows ?? MAX_IMPORT_ROWS,
    maxZipFiles: input?.maxZipFiles ?? MAX_ZIP_FILES,
    maxUncompressed: input?.maxUncompressed ?? MAX_IMPORT_BYTES,
  };
}

/** BCP-47 tag when `raw` is an ISO 639-1 language, optionally with a script or region. */
export function languageTag(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  s = s.replace(/\.lproj$/i, '');
  const values = /^values-(.+)$/i.exec(s);
  if (values) s = values[1];
  if (/^values$/i.test(s)) return null;
  if (/^b\+/i.test(s)) s = s.slice(2).replace(/\+/g, '-');
  else s = s.replace(/_/g, '-');
  s = s.replace(/-r([A-Za-z]{2})$/i, '-$1');
  const parts = s.split('-').filter(Boolean);
  if (!parts.length || !ISO639_1.has(parts[0].toLowerCase())) return null;
  const lang = parts[0].toLowerCase();
  const rest: string[] = [];
  for (const part of parts.slice(1)) {
    if (/^[A-Za-z]{4}$/.test(part)) {
      rest.push(part[0].toUpperCase() + part.slice(1).toLowerCase());
    } else if (/^[A-Za-z]{2}$/.test(part)) rest.push(part.toUpperCase());
    else if (/^\d{3}$/.test(part)) rest.push(part);
    else break;
  }
  return [lang, ...rest].join('-');
}

function languageFromSegment(segment: string): string | null {
  return languageTag(segment);
}

function cleanNamespace(raw: string): string | null {
  const text = raw.trim();
  if (!text || text === '.' || text === '..') return null;
  if (text.length > 200 || /[\s/\\]/.test(text) || text.includes('\0')) return null;
  return text;
}

function extension(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot + 1).toLowerCase();
}

type PathHint = { language: string | null; namespace: string | null };

function splitStem(stem: string): PathHint {
  const generic = GENERIC_STEMS.has(stem.toLowerCase());
  const suffixed = /^(.+?)[_-]([A-Za-z]{2,3}(?:[_-][A-Za-z0-9]{2,8})*)$/.exec(stem);
  if (suffixed) {
    const language = languageTag(suffixed[2]);
    const namespace = cleanNamespace(suffixed[1]);
    if (language && namespace && !GENERIC_STEMS.has(suffixed[1].toLowerCase())) {
      return { language, namespace };
    }
    if (language) return { language, namespace: null };
  }
  const language = languageTag(stem);
  if (language) return { language, namespace: null };
  if (generic) return { language: null, namespace: null };
  return { language: null, namespace: cleanNamespace(stem) };
}

/** Language and namespace implied by a relative path (`locales/nl/common.json`). */
export function inferPath(filename: string): PathHint {
  const parts = filename
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .split('/')
    .filter((part) => part && part !== '.');
  const base = parts.pop() ?? '';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  let language: string | null = null;
  for (let i = parts.length - 1; i >= 0; i--) {
    const found = languageFromSegment(parts[i]);
    if (found) {
      language = found;
      break;
    }
  }
  const fromStem = splitStem(stem);
  if (!language) language = fromStem.language;
  let namespace = fromStem.namespace;
  if (!namespace) {
    for (let i = parts.length - 1; i >= 0; i--) {
      if (languageFromSegment(parts[i])) continue;
      if (SKIP_DIRS.has(parts[i].toLowerCase())) continue;
      namespace = cleanNamespace(parts[i]);
      if (namespace) break;
    }
  }
  return { language, namespace };
}

function sniffXml(text: string): FormatId {
  const head = text.slice(0, 8000).toLowerCase();
  if (head.includes('<xliff')) {
    if (/version\s*=\s*["']2\.0["']/.test(head) || head.includes('xliff:document:2.0')) {
      return 'xliff-2.0';
    }
    return 'xliff-1.2';
  }
  if (head.includes('<plist')) return 'stringsdict';
  if (head.includes('<resources')) return 'android-xml';
  throw new FormatParseError(
    'unknown',
    'The XML file is not XLIFF, Android resources or a stringsdict.',
  );
}

function sniffJson(text: string): FormatId {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new FormatParseError(
      'json-nested',
      error instanceof Error ? error.message : 'Invalid JSON',
    );
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'json-nested';
  const record = value as Record<string, unknown>;
  if (typeof record['@@locale'] === 'string') return 'arb';
  if ('sourceLanguage' in record && 'strings' in record) return 'xcstrings';
  const keys = Object.keys(record);
  const flat =
    keys.length > 0 &&
    keys.every(
      (key) =>
        key.includes(':') &&
        (typeof record[key] === 'string' ||
          typeof record[key] === 'number' ||
          typeof record[key] === 'boolean'),
    );
  return flat ? 'json-flat' : 'json-nested';
}

function chooseFormat(filename: string, text: string): FormatId {
  const ext = extension(filename);
  if (ext === 'yaml' || ext === 'yml') return 'yaml';
  if (ext === 'po' || ext === 'pot') return 'po';
  if (ext === 'arb') return 'arb';
  if (ext === 'strings') return 'strings';
  if (ext === 'stringsdict') return 'stringsdict';
  if (ext === 'xcstrings') return 'xcstrings';
  if (ext === 'csv') return 'csv';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'xliff' || ext === 'xlf' || ext === 'xml') return sniffXml(text);
  if (ext === 'json') return sniffJson(text);
  const head = text.trimStart().slice(0, 200);
  if (head.startsWith('{') || head.startsWith('[')) return sniffJson(text);
  if (head.startsWith('<') || head.startsWith('<?')) return sniffXml(text);
  if (/(^|\n)msgid\s/.test(text)) return 'po';
  if (/^"[^"\n]*"\s*=\s*"/.test(text.trimStart())) return 'strings';
  const first = text.split(/\r?\n/, 1)[0]?.toLowerCase() ?? '';
  if (first.includes('namespace') && first.includes('key') && first.includes('language')) {
    return 'csv';
  }
  throw new FormatParseError('unknown', 'The file format was not recognized.');
}

function contentLanguage(format: FormatId, text: string, warnings: FormatWarning[]): string | null {
  if (format === 'po') {
    const match = /"Language:\s*([^\\"]+)/.exec(text);
    if (!match) return null;
    const token = match[1].trim().split(/[.@\s]/)[0] ?? '';
    return languageTag(token);
  }
  if (format === 'arb') {
    const match = /"@@locale"\s*:\s*"([^"]+)"/.exec(text);
    return match ? languageTag(match[1]) : null;
  }
  if (format === 'xliff-1.2' || format === 'xliff-2.0') {
    const re =
      format === 'xliff-2.0'
        ? /trgLang\s*=\s*["']([^"']+)["']/gi
        : /target-language\s*=\s*["']([^"']+)["']/gi;
    const found = new Set<string>();
    for (const match of text.matchAll(re)) {
      const tag = languageTag(match[1] ?? '');
      if (tag) found.add(tag);
    }
    if (found.size > 1) {
      warnings.push({
        code: 'mixed_languages',
        message: `The file names more than one target language (${[...found].join(', ')}).`,
      });
      return null;
    }
    return found.size === 1 ? [...found][0] : null;
  }
  return null;
}

function capWarnings(warnings: FormatWarning[]): FormatWarning[] {
  if (warnings.length <= 100) return warnings;
  return [
    ...warnings.slice(0, 100),
    {
      code: 'warnings_truncated',
      message: `${warnings.length - 100} more warnings were omitted.`,
    },
  ];
}

function unique(values: Array<string | null>): string[] {
  const out: string[] = [];
  for (const value of values) {
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

function oneOf<T extends string>(values: Array<T | null>): T | null {
  const found = unique(values);
  return found.length === 1 ? (found[0] as T) : null;
}

function fail(error: unknown, filename: string): DetectFailure {
  if (error instanceof ZipReadError) {
    const status = error.code === 'too_large' ? 413 : 400;
    return { ok: false, status, error: error.message };
  }
  if (error instanceof FormatParseError) {
    const status = error.format === 'unknown' ? 415 : 400;
    return { ok: false, status, error: `${filename}: ${error.message}` };
  }
  if (error instanceof UnknownFormatError) {
    return { ok: false, status: 415, error: `${filename}: ${error.message}` };
  }
  throw error;
}

function finishFile(
  filename: string,
  format: FormatId,
  bytes: Uint8Array,
  path: PathHint,
): ParsedFile {
  const text = format === 'xlsx' ? '' : asText(bytes);
  const warnings: FormatWarning[] = [];
  const fromContent = format === 'xlsx' ? null : contentLanguage(format, text, warnings);
  let language = fromContent ?? path.language;
  if (fromContent && path.language && fromContent !== path.language) {
    warnings.push({
      code: 'language_mismatch',
      message: `The path says ${path.language} and the file says ${fromContent}. The file is used.`,
    });
    language = fromContent;
  }
  const parsed = parse(format, bytes, language ? { language } : undefined);
  warnings.push(...parsed.warnings);
  const entries: ParsedEntry[] = [];
  for (const entry of parsed.entries) {
    const namespace = cleanNamespace(entry.namespace) ?? 'default';
    if (!entry.key || entry.key.includes('\0')) {
      warnings.push({
        code: 'empty_key',
        message: 'An entry with an empty key was skipped.',
        path: namespace,
      });
      continue;
    }
    const entryLanguage = entry.language ? (languageTag(entry.language) ?? language) : language;
    entries.push({
      namespace,
      key: entry.key,
      value: entry.value,
      language: entryLanguage,
    });
  }
  const usePathNamespace =
    path.namespace !== null &&
    entries.length > 0 &&
    entries.every((e) => e.namespace === 'default');
  const stamped = usePathNamespace
    ? entries.map((entry) => ({ ...entry, namespace: path.namespace as string }))
    : entries;
  const namespaces = unique(stamped.map((entry) => entry.namespace));
  const languages = unique(stamped.map((entry) => entry.language));
  return {
    filename,
    format,
    language: languages.length === 1 ? languages[0] : stamped.length === 0 ? language : null,
    namespace:
      namespaces.length === 1 ? namespaces[0] : stamped.length === 0 ? path.namespace : null,
    entries: stamped,
    warnings: capWarnings(warnings),
  };
}

function parseOne(filename: string, bytes: Uint8Array): ParsedFile {
  const text = asText(bytes);
  const format = chooseFormat(filename, text);
  return finishFile(filename, format, bytes, inferPath(filename));
}

function hasWorkbook(files: readonly ZipEntry[]): boolean {
  return files.some((file) => /(^|\/)xl\/workbook\.xml$/i.test(file.name));
}

const LOCALE_EXT = new Set([
  'json',
  'yml',
  'yaml',
  'po',
  'pot',
  'arb',
  'csv',
  'strings',
  'stringsdict',
  'xcstrings',
  'xliff',
  'xlf',
  'xml',
]);

function archiveHasLocales(files: readonly ZipEntry[]): boolean {
  return files.some((file) => {
    const name = file.name.toLowerCase();
    if (name.startsWith('xl/') || name.startsWith('docprops/') || name.startsWith('_rels/')) {
      return false;
    }
    if (name === '[content_types].xml') return false;
    return LOCALE_EXT.has(extension(name));
  });
}

function skipZipEntry(name: string): boolean {
  const base = name.split('/').pop() ?? name;
  if (!base || base.startsWith('.')) return true;
  if (name.startsWith('__MACOSX/') || name.includes('/__MACOSX/')) return true;
  return false;
}

function summarize(files: ParsedFile[]): ParsedUpload {
  return {
    format: oneOf(files.map((file) => file.format)),
    language: oneOf(files.map((file) => file.language)),
    namespace: oneOf(files.map((file) => file.namespace)),
    files,
  };
}

function tooMany(count: number, max: number): DetectFailure | null {
  if (count <= max) return null;
  return { ok: false, status: 413, error: `Too many rows (max ${max}).` };
}

/**
 * Detect one upload: a translation file, an xlsx workbook, or a zip of translation files.
 * Nothing is written. `limits` is for tests; the route uses the defaults (20 MB, 20 000 rows).
 */
export function detectUpload(
  filename: string,
  bytes: Uint8Array,
  input?: DetectLimits,
): { ok: true; upload: ParsedUpload } | DetectFailure {
  const limits = limitsOf(input);
  if (bytes.length === 0) return { ok: false, status: 400, error: 'The file is empty.' };
  if (bytes.length > limits.maxBytes) {
    return { ok: false, status: 413, error: 'File too large (max 20 MB).' };
  }
  const safeName = filename.replace(/\\/g, '/').split('/').pop() || 'upload';
  try {
    if (isZipBytes(bytes)) {
      let packed = readZip(bytes, {
        maxFiles: limits.maxZipFiles,
        maxUncompressed: limits.maxUncompressed,
      });
      let unpacked = packed.reduce((sum, entry) => sum + entry.bytes.length, 0);
      const asXlsx =
        extension(safeName) === 'xlsx' || (hasWorkbook(packed) && !archiveHasLocales(packed));
      if (asXlsx) {
        packed = [];
        const file = finishFile(filename, 'xlsx', bytes, inferPath(filename));
        const over = tooMany(file.entries.length, limits.maxRows);
        if (over) return over;
        return { ok: true, upload: summarize([file]) };
      }
      const files: ParsedFile[] = [];
      for (const entry of packed) {
        if (skipZipEntry(entry.name)) continue;
        if (isZipBytes(entry.bytes) && extension(entry.name) !== 'xlsx') {
          return { ok: false, status: 400, error: 'Nested zip archives are not accepted.' };
        }
        try {
          if (extension(entry.name) === 'xlsx' || isZipBytes(entry.bytes)) {
            const inner = readZip(entry.bytes, {
              maxFiles: limits.maxZipFiles,
              maxUncompressed: limits.maxUncompressed - unpacked,
            });
            unpacked += inner.reduce((sum, item) => sum + item.bytes.length, 0);
          }
          files.push(parseOne(entry.name, entry.bytes));
        } catch (error) {
          return fail(error, entry.name.split('/').pop() || entry.name);
        }
      }
      if (!files.length) {
        return { ok: false, status: 400, error: 'The archive has no translation files.' };
      }
      const over = tooMany(
        files.reduce((sum, file) => sum + file.entries.length, 0),
        limits.maxRows,
      );
      if (over) return over;
      return { ok: true, upload: summarize(files) };
    }
    const file = parseOne(filename, bytes);
    const over = tooMany(file.entries.length, limits.maxRows);
    if (over) return over;
    return { ok: true, upload: summarize([file]) };
  } catch (error) {
    return fail(error, safeName);
  }
}

/**
 * Read a request body, stopping once `max` bytes are exceeded.
 * Returns null when the body is larger than `max` (the extra bytes are not kept).
 */
export async function readUploadBody(req: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) {
    const buf = new Uint8Array(await req.arrayBuffer());
    return buf.length > max ? null : buf;
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Client-supplied relative path used only as a hint. Never a filesystem path. */
export function uploadPath(value: string): string | null {
  const text = value.replace(/\\/g, '/').trim();
  if (!text || text.length > 240 || text.includes('\0')) return null;
  if (text.startsWith('/') || /^[A-Za-z]:/.test(text)) return null;
  if (text.split('/').some((part) => part === '..')) return null;
  return text;
}
