import { XMLParser } from 'fast-xml-parser';
import { FormatParseError, type FormatWarning } from './types';
import { snippet, warn } from './util';
import { assertNoXmlDtd } from './xml';

/**
 * Ordered XML for untrusted translation files (TMX, TBX).
 * Document types and entity declarations are refused (`assertNoXmlDtd`).
 * The parser does not expand entities; only the five predefined XML entities
 * and numeric character references are decoded afterwards.
 */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  removeNSPrefix: true,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  htmlEntities: false,
  preserveOrder: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
  maxNestedTags: 100,
});

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Predefined XML entities and numeric character references. Other `&name;` forms stay literal. */
export function decodeXmlChars(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (all, body: string) => {
    if (body[0] !== '#') return NAMED[body] ?? all;
    const hex = body[1] === 'x' || body[1] === 'X';
    const cp = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return all;
    }
    return String.fromCodePoint(cp);
  });
}

export type OrderedNode = Record<string, unknown>;

function decodeTree(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) decodeTree(item);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as OrderedNode;
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') record[key] = decodeXmlChars(value);
    else decodeTree(value);
  }
}

export function parseXmlOrdered(input: string, format: string): OrderedNode[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (!text.trim()) throw new FormatParseError(format, 'The XML document is empty.');
  if (text.includes('\0')) throw new FormatParseError(format, 'The XML document is not UTF-8.');
  assertNoXmlDtd(text, format);
  let value: unknown;
  try {
    value = parser.parse(text);
  } catch (error) {
    throw new FormatParseError(format, error instanceof Error ? error.message : 'Invalid XML');
  }
  decodeTree(value);
  if (!Array.isArray(value)) throw new FormatParseError(format, 'The XML document is empty.');
  return value as OrderedNode[];
}

export function tagName(node: OrderedNode): string {
  for (const key of Object.keys(node)) if (key !== ':@') return key;
  return '';
}

export function tagChildren(node: OrderedNode): OrderedNode[] {
  for (const [key, value] of Object.entries(node)) {
    if (key === ':@') continue;
    if (Array.isArray(value)) return value.filter(isOrdered);
  }
  return [];
}

function isOrdered(value: unknown): value is OrderedNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function orderedAttr(node: OrderedNode, name: string): string {
  const attrs = node[':@'];
  if (!attrs || typeof attrs !== 'object') return '';
  const value = (attrs as Record<string, unknown>)[`@_${name}`];
  return value === undefined || value === null ? '' : String(value);
}

export function rootNamed(doc: readonly OrderedNode[], name: string): OrderedNode | null {
  return doc.find((node) => tagName(node) === name) ?? null;
}

/** Text in document order. Child tags are named in a warning; their text is kept. */
export function orderedText(node: OrderedNode, warnings: FormatWarning[], path: string): string {
  const parts: string[] = [];
  const tags: string[] = [];
  walk(tagChildren(node), parts, tags);
  const text = parts.join('').trim();
  if (tags.length) {
    cappedWarn(
      warnings,
      'markup',
      `Markup in ${path} is stored as plain text (${tags.join(', ')}). Kept text: ${snippet(text)}`,
      path,
    );
  }
  return text;
}

function walk(nodes: readonly OrderedNode[], parts: string[], tags: string[]) {
  for (const node of nodes) {
    const name = tagName(node);
    if (name === '#text') {
      const value = node['#text'];
      if (typeof value === 'string') parts.push(value);
      continue;
    }
    if (!name || name.startsWith('?') || name.startsWith('#')) continue;
    tags.push(name);
    walk(tagChildren(node), parts, tags);
  }
}

export const PARSE_WARNING_CAP = 100;

export function cappedWarn(
  warnings: FormatWarning[],
  code: string,
  message: string,
  path?: string,
) {
  if (warnings.some((w) => w.code === 'warnings_truncated')) return;
  if (warnings.length >= PARSE_WARNING_CAP) {
    warn(warnings, 'warnings_truncated', 'Further warnings were omitted.');
    return;
  }
  warn(warnings, code, message, path);
}
