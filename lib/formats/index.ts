import { androidXml } from './android';
import { stringsFormat, stringsdictFormat, xcstringsFormat } from './apple';
import { arbFormat } from './arb';
import { csvFormat } from './csv';
import { jsonFlat, jsonNested } from './json';
import { poFormat } from './po';
import { xliff12, xliff20 } from './xliff';
import { xlsxFormat } from './xlsx';
import { yamlFormat } from './yaml';
import {
  UnknownFormatError,
  type FormatAdapter,
  type FormatEntry,
  type FormatId,
  type FormatOptions,
  type ParseResult,
  type SerializeResult,
} from './types';

const adapters: readonly FormatAdapter[] = [
  jsonNested,
  jsonFlat,
  yamlFormat,
  poFormat,
  xliff12,
  xliff20,
  androidXml,
  arbFormat,
  stringsFormat,
  stringsdictFormat,
  xcstringsFormat,
  csvFormat,
  xlsxFormat,
];

const byId = new Map<string, FormatAdapter>(adapters.map((adapter) => [adapter.id, adapter]));

export function listFormats(): FormatId[] {
  return adapters.map((adapter) => adapter.id);
}

export function getFormat(id: string): FormatAdapter | undefined {
  return byId.get(id);
}

export function parse(
  id: string,
  input: string | Uint8Array,
  options?: FormatOptions,
): ParseResult {
  const format = byId.get(id);
  if (!format) throw new UnknownFormatError(id);
  return format.parse(input, options);
}

export function serialize(
  id: string,
  entries: readonly FormatEntry[],
  options?: FormatOptions,
): SerializeResult {
  const format = byId.get(id);
  if (!format) throw new UnknownFormatError(id);
  return format.serialize(entries, options);
}

export type {
  FormatAdapter,
  FormatEntry,
  FormatId,
  FormatOptions,
  FormatWarning,
  ParseResult,
  SerializeResult,
} from './types';
export { FormatParseError, UnknownFormatError } from './types';
