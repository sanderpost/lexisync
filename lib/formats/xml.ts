import { XMLParser } from 'fast-xml-parser';
import { FormatParseError, type FormatWarning } from './types';
import { snippet, warn } from './util';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  removeNSPrefix: true,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
});

/**
 * Refuse a DTD that could expand entities. fast-xml-parser does not fetch
 * external entities. The one exception is the Apple property-list DOCTYPE,
 * which `.stringsdict` files carry and which has no internal subset.
 * Any other document type, or an entity declaration, is refused.
 */
const APPLE_PLIST_DOCTYPE =
  /^<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN"\s+"http:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>$/i;

export function assertNoXmlDtd(text: string, format: string): void {
  if (/<!ENTITY/i.test(text) || /<!DOCTYPE\b[^>]*\[/i.test(text)) {
    throw new FormatParseError(
      format,
      'XML with a document type or an entity declaration is not accepted.',
    );
  }
  const docs = text.match(/<!DOCTYPE\b[^>]*>/gi) ?? [];
  for (const doc of docs) {
    const applePlist = format === 'stringsdict' && APPLE_PLIST_DOCTYPE.test(doc.trim());
    if (!applePlist) {
      throw new FormatParseError(
        format,
        'XML with a document type or an entity declaration is not accepted.',
      );
    }
  }
}

export function parseXml(input: string, format: string): Record<string, unknown> {
  const text = input.trim();
  if (!text) throw new FormatParseError(format, 'The XML document is empty.');
  assertNoXmlDtd(text, format);
  let value: unknown;
  try {
    value = parser.parse(text);
  } catch (error) {
    throw new FormatParseError(format, error instanceof Error ? error.message : 'Invalid XML');
  }
  if (!value || typeof value !== 'object') {
    throw new FormatParseError(format, 'The XML document is empty.');
  }
  return value as Record<string, unknown>;
}

export function asList(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function isNode(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function attr(node: unknown, name: string): string {
  if (!isNode(node)) return '';
  const value = node[`@_${name}`];
  return value === undefined || value === null ? '' : String(value);
}

/** Element text. Child tags are named in a warning; their text is not dropped quietly. */
export function elementText(node: unknown, warnings: FormatWarning[], path: string): string {
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node);
  }
  if (!isNode(node)) return '';
  const chunks: string[] = [];
  const text = node['#text'];
  if (typeof text === 'string') chunks.push(text);
  else if (Array.isArray(text)) {
    for (const part of text) if (typeof part === 'string') chunks.push(part);
  }
  const markup: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('@_') || key === '#text') continue;
    markup.push(`${key}: ${snippet(value)}`);
  }
  if (markup.length) {
    warn(
      warnings,
      'markup',
      `Markup in ${path} is not stored as tags: ${markup.join('; ')}. Kept text: ${snippet(chunks.join(''))}`,
      path,
    );
  }
  return chunks.join('');
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
