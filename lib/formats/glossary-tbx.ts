/**
 * Glossary TBX (P2-11), a small TBX subset.
 *
 * Reads <termEntry> (and TBX-Core <conceptEntry>) with language sections
 * <langSec> (or <langSet>) and term sections <termSec> (or <tig>/<ntig>).
 * The source section is the one in the project's source language, else the first.
 * Every other section gives one glossary term per <term>.
 *
 * Kind, when the file does not carry LexiSync's own field:
 * - administrativeStatus starting with forbiddenTerm, deprecatedTerm,
 *   supersededTerm or obsoleteTerm (or "forbidden"/"deprecated"): forbidden.
 *   A forbidden target term becomes a forbidden term for that target word.
 * - admittedTerm or preferredTerm: preferred. Any other administrativeStatus: required.
 * - no administrativeStatus: preferred.
 * LexiSync writes kind, caseSensitive, enabled and notes as
 * <descrip type="x-lexisync-..."> and <note>, and reads those first.
 * A term for every target language (blank language) is written as the source
 * section plus <descrip type="x-lexisync-target">; a one-language entry without
 * that field is read as a forbidden term, with a warning.
 * Document types and entity declarations are refused (parseXmlOrdered).
 * Inline markup inside a term is stored as plain text and named in a warning.
 */
import { FormatParseError, type FormatWarning } from './types';
import { escapeXml } from './xml';
import { snippet } from './util';
import { MAX_IMPORT_ROWS } from './detect';
import type { GlossaryFileTerm, GlossaryKind, GlossaryParseResult } from './glossary-csv';
import {
  cappedWarn,
  orderedAttr,
  orderedText,
  parseXmlOrdered,
  tagChildren,
  tagName,
  type OrderedNode,
} from './xml-safe';

export type TbxContext = {
  /** Project source language, used to pick the source section. */
  sourceLanguage: string;
};

const ENTRY = new Set(['termEntry', 'conceptEntry']);
const LANGSEC = new Set(['langSec', 'langSet']);
const TERMSEC = new Set(['termSec', 'tig', 'ntig']);
const LANG = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{1,8})*$/;

function fold(code: string): string {
  return code.trim().replace(/_/g, '-').toLowerCase();
}

function langOf(node: OrderedNode): string {
  return (orderedAttr(node, 'lang') || orderedAttr(node, 'xml:lang')).trim();
}

function* descendants(node: OrderedNode): Generator<OrderedNode> {
  for (const child of tagChildren(node)) {
    yield child;
    yield* descendants(child);
  }
}

function findAll(root: OrderedNode, names: Set<string>): OrderedNode[] {
  const out: OrderedNode[] = [];
  const walk = (nodes: readonly OrderedNode[]) => {
    for (const node of nodes) {
      if (names.has(tagName(node))) out.push(node);
      else walk(tagChildren(node));
    }
  };
  walk(tagChildren(root));
  return out;
}

export function kindFromStatus(raw: string): GlossaryKind | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (
    v.startsWith('forbiddenterm') ||
    v.startsWith('deprecatedterm') ||
    v.startsWith('supersededterm') ||
    v.startsWith('obsoleteterm') ||
    v === 'forbidden' ||
    v === 'deprecated' ||
    v === 'not recommended'
  ) {
    return 'forbidden';
  }
  if (
    v.startsWith('admittedterm') ||
    v.startsWith('preferredterm') ||
    v === 'admitted' ||
    v === 'preferred'
  ) {
    return 'preferred';
  }
  return 'required';
}

function boolValue(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === 'yes' || v === '1') return true;
  if (v === 'false' || v === 'no' || v === '0') return false;
  return null;
}

type Term = {
  text: string;
  status: string;
  kind: GlossaryKind | null;
  caseSensitive: boolean | null;
  enabled: boolean | null;
  notes: string;
  allLanguageTarget: string;
};

type Section = { lang: string; terms: Term[]; notes: string };

function readTerm(node: OrderedNode, warnings: FormatWarning[], path: string): Term {
  const term: Term = {
    text: '',
    status: '',
    kind: null,
    caseSensitive: null,
    enabled: null,
    notes: '',
    allLanguageTarget: '',
  };
  const notes: string[] = [];
  if (tagName(node) === 'term') {
    term.text = orderedText(node, warnings, path).trim();
    return term;
  }
  for (const part of descendants(node)) {
    const name = tagName(part);
    const value = () => orderedText(part, warnings, path).trim();
    if (name === 'term' && !term.text) {
      term.text = value();
    } else if (name === 'termNote' && orderedAttr(part, 'type') === 'administrativeStatus') {
      term.status = value();
    } else if (name === 'descrip' || name === 'admin') {
      const type = orderedAttr(part, 'type');
      if (type === 'x-lexisync-kind' && ['required', 'preferred', 'forbidden'].includes(value())) {
        term.kind = value() as GlossaryKind;
      } else if (type === 'x-lexisync-caseSensitive') {
        term.caseSensitive = boolValue(value());
      } else if (type === 'x-lexisync-enabled') {
        term.enabled = boolValue(value());
      } else if (type === 'x-lexisync-target') {
        term.allLanguageTarget = value();
      }
    } else if (name === 'note') {
      const text = value();
      if (text) notes.push(text);
    }
  }
  term.notes = notes.join(' ');
  return term;
}

function readSection(node: OrderedNode, warnings: FormatWarning[], path: string): Section {
  const section: Section = { lang: langOf(node), terms: [], notes: '' };
  const notes: string[] = [];
  for (const child of tagChildren(node)) {
    const name = tagName(child);
    if (name === 'note') {
      const text = orderedText(child, warnings, path).trim();
      if (text) notes.push(text);
    } else if (TERMSEC.has(name) || name === 'term') {
      section.terms.push(readTerm(child, warnings, `${path}/${section.lang || '?'}`));
    }
  }
  section.notes = notes.join(' ');
  return section;
}

export function parseGlossaryTbx(
  input: string,
  context: TbxContext,
  options?: { maxEntries?: number },
): GlossaryParseResult {
  const max = Math.min(options?.maxEntries ?? MAX_IMPORT_ROWS, MAX_IMPORT_ROWS);
  const doc = parseXmlOrdered(input, 'tbx');
  const root = doc.find((node) => ['tbx', 'martif'].includes(tagName(node)));
  if (!root) throw new FormatParseError('tbx', 'The document has no tbx root.');
  const warnings: FormatWarning[] = [];
  const entries = findAll(root, ENTRY);
  const terms: GlossaryFileTerm[] = [];
  const wantedSource = fold(context.sourceLanguage);
  const push = (term: GlossaryFileTerm) => {
    if (terms.length >= max) {
      throw new FormatParseError('tbx', `The file has more than ${max} glossary terms.`);
    }
    terms.push(term);
  };

  entries.forEach((entry, entryIndex) => {
    const path = `termEntry[${entryIndex}]`;
    const sections = tagChildren(entry)
      .filter((child) => LANGSEC.has(tagName(child)))
      .map((child) => readSection(child, warnings, path))
      .filter((section) => section.terms.some((t) => t.text));
    if (!sections.length) {
      cappedWarn(warnings, 'empty_entry', `${path} has no terms and was left out.`, path);
      return;
    }
    let sourceIndex = sections.findIndex((s) => s.lang && fold(s.lang) === wantedSource);
    if (sourceIndex < 0) sourceIndex = 0;
    const source = sections[sourceIndex];
    const head = source.terms.find((t) => t.text) as Term;
    const others = sections.filter((_, i) => i !== sourceIndex);

    if (!others.length) {
      const kind = head.kind ?? kindFromStatus(head.status);
      if (kind !== 'forbidden' && head.allLanguageTarget) {
        push({
          sourceTerm: head.text,
          languageCode: '',
          targetTerm: head.allLanguageTarget,
          kind: kind ?? 'preferred',
          caseSensitive: head.caseSensitive ?? false,
          notes: head.notes || source.notes,
          enabled: head.enabled ?? true,
        });
        return;
      }
      if (kind !== 'forbidden') {
        cappedWarn(
          warnings,
          'no_target',
          `${path} (${snippet(head.text)}) has only one language and no target. It was read as a forbidden term.`,
          path,
        );
      }
      push({
        sourceTerm: head.text,
        languageCode: source.lang && fold(source.lang) !== wantedSource ? source.lang : '',
        targetTerm: '',
        kind: 'forbidden',
        caseSensitive: head.caseSensitive ?? false,
        notes: head.notes || source.notes,
        enabled: head.enabled ?? true,
      });
      return;
    }

    if ((head.kind ?? kindFromStatus(head.status)) === 'forbidden') {
      push({
        sourceTerm: head.text,
        languageCode: '',
        targetTerm: '',
        kind: 'forbidden',
        caseSensitive: head.caseSensitive ?? false,
        notes: head.notes || source.notes,
        enabled: head.enabled ?? true,
      });
      return;
    }

    for (const section of others) {
      section.terms
        .filter((t) => t.text)
        .forEach((term, i) => {
          const kind = term.kind ?? kindFromStatus(term.status) ?? 'preferred';
          if (kind === 'forbidden') {
            push({
              sourceTerm: term.text,
              languageCode: section.lang,
              targetTerm: '',
              kind,
              caseSensitive: term.caseSensitive ?? false,
              notes: term.notes || section.notes,
              enabled: term.enabled ?? true,
            });
            return;
          }
          if (i > 0) {
            cappedWarn(
              warnings,
              'synonym',
              `${path}: ${snippet(term.text)} is another ${section.lang} term for ${snippet(head.text)}. One source term and language keep one target.`,
              path,
            );
          }
          push({
            sourceTerm: head.text,
            languageCode: section.lang,
            targetTerm: term.text,
            kind,
            caseSensitive: term.caseSensitive ?? false,
            notes: term.notes || section.notes,
            enabled: term.enabled ?? true,
          });
        });
    }
  });
  if (!entries.length) {
    cappedWarn(warnings, 'no_entries', 'The TBX file has no termEntry elements.');
  }
  return { terms, warnings };
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function xmlText(value: string): string {
  return escapeXml(value.replace(new RegExp(CONTROL.source, 'g'), ''));
}

function langAttr(code: string, fallback: string): string {
  return LANG.test(code) ? code : fallback;
}

function ownFields(t: GlossaryFileTerm): string {
  return (
    `<descrip type="x-lexisync-kind">${t.kind}</descrip>` +
    `<descrip type="x-lexisync-caseSensitive">${t.caseSensitive ? 'true' : 'false'}</descrip>` +
    `<descrip type="x-lexisync-enabled">${t.enabled ? 'true' : 'false'}</descrip>` +
    (t.notes ? `<note>${xmlText(t.notes)}</note>` : '')
  );
}

/** Writes TBX (TBX-Basic style, termEntry/langSec/termSec). */
export function serializeGlossaryTbx(
  terms: readonly GlossaryFileTerm[],
  context: TbxContext,
): string {
  const src = langAttr(context.sourceLanguage, 'en');
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<tbx type="TBX-Basic" style="dca" xml:lang="${escapeXml(src)}" xmlns="urn:iso:std:iso:30042:ed-2">`,
    '<tbxHeader><fileDesc><sourceDesc><p>LexiSync glossary</p></sourceDesc></fileDesc></tbxHeader>',
    '<text><body>',
  ];
  const sorted = [...terms].sort(
    (a, b) =>
      a.sourceTerm.localeCompare(b.sourceTerm) || a.languageCode.localeCompare(b.languageCode),
  );
  sorted.forEach((t, i) => {
    lines.push(`<termEntry id="c${i + 1}">`);
    if (t.kind === 'forbidden') {
      const lang = t.languageCode ? langAttr(t.languageCode, src) : src;
      lines.push(
        `<langSec xml:lang="${escapeXml(lang)}"><termSec><term>${xmlText(t.sourceTerm)}</term><termNote type="administrativeStatus">forbiddenTerm-admn-sts</termNote>${ownFields(t)}</termSec></langSec>`,
      );
    } else if (!t.languageCode) {
      lines.push(
        `<langSec xml:lang="${escapeXml(src)}"><termSec><term>${xmlText(t.sourceTerm)}</term><descrip type="x-lexisync-target">${xmlText(t.targetTerm)}</descrip>${ownFields(t)}</termSec></langSec>`,
      );
    } else {
      lines.push(
        `<langSec xml:lang="${escapeXml(src)}"><termSec><term>${xmlText(t.sourceTerm)}</term></termSec></langSec>`,
        `<langSec xml:lang="${escapeXml(t.languageCode)}"><termSec><term>${xmlText(t.targetTerm)}</term>${ownFields(t)}</termSec></langSec>`,
      );
    }
    lines.push('</termEntry>');
  });
  lines.push('</body></text>', '</tbx>', '');
  return lines.join('\n');
}
