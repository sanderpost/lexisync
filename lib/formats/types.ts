/**
 * File formats (P2-03). A parser returns catalog entries plus warnings.
 * Plural forms are i18next suffix keys (`items_one`, `items_few`, …).
 * Anything a format cannot store is named in a warning, with the text.
 */

/** One string in a catalog. */
export type FormatEntry = {
  /** `default` when the file has a single unnamed namespace. */
  namespace: string;
  /** Identifier. Plurals use `_zero|_one|_two|_few|_many|_other` and `_ordinal_*`. */
  key: string;
  value: string;
  /** Set when one file holds several languages. */
  language?: string;
  /** Source-language text for bilingual formats (XLIFF). */
  source?: string;
  /** Comment, when the format round-trips one. */
  comment?: string;
};

export type FormatWarning = {
  code: string;
  message: string;
  path?: string;
};

export type ParseResult = {
  entries: FormatEntry[];
  warnings: FormatWarning[];
};

export type FormatOptions = {
  /** Language of a single-language file. Plural indexes and file headers use it. */
  language?: string;
  /** Namespace of a file that does not name one itself. */
  namespace?: string;
  /** Source language for bilingual formats (XLIFF). */
  sourceLanguage?: string;
};

export type FormatId =
  | 'json-nested'
  | 'json-flat'
  | 'yaml'
  | 'po'
  | 'xliff-1.2'
  | 'xliff-2.0'
  | 'android-xml'
  | 'arb'
  | 'strings'
  | 'stringsdict'
  | 'xcstrings'
  | 'csv'
  | 'xlsx';

export type SerializeResult = {
  output: string | Uint8Array;
  warnings: FormatWarning[];
};

export type FormatAdapter = {
  id: FormatId;
  extensions: readonly string[];
  mediaType: string;
  parse(input: string | Uint8Array, options?: FormatOptions): ParseResult;
  serialize(entries: readonly FormatEntry[], options?: FormatOptions): SerializeResult;
};

export class FormatParseError extends Error {
  readonly format: string;
  constructor(format: string, message: string) {
    super(message);
    this.name = 'FormatParseError';
    this.format = format;
  }
}

export class UnknownFormatError extends Error {
  readonly format: string;
  constructor(format: string) {
    super(`Unknown format "${format}".`);
    this.name = 'UnknownFormatError';
    this.format = format;
  }
}

export const DEFAULT_NAMESPACE = 'default';
