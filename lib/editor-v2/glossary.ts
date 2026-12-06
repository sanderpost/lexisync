/**
 * Editor v2 glossary matching (ED-9 hits, ED-13 underline + checks).
 * Terms match on word boundaries (letters/digits around them stop a match);
 * the caseSensitive flag is honoured.
 */
import type { EditorT } from './i18n';
import type { LiveFinding } from './live-checks';

export type EditorGlossaryTerm = {
  id: string;
  sourceTerm: string;
  targetTerm: string | null;
  kind: 'required' | 'preferred' | 'forbidden' | string;
  caseSensitive: boolean;
  languageCode: string | null;
  notes?: string | null;
};

export type TermRange = { from: number; to: number; term: EditorGlossaryTerm };

const WORD = /[\p{L}\p{N}_]/u;

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Every occurrence of `needle` in `text` on word boundaries. */
export function findOccurrences(text: string, needle: string, caseSensitive: boolean): number[] {
  if (!needle.trim()) return [];
  const re = new RegExp(escape(needle), caseSensitive ? 'gu' : 'giu');
  const out: number[] = [];
  for (const m of text.matchAll(re)) {
    const at = m.index!;
    const before = text[at - 1];
    const after = text[at + m[0].length];
    if ((before && WORD.test(before)) || (after && WORD.test(after))) continue;
    out.push(at);
  }
  return out;
}

/** Ranges of glossary source terms in a (source) text; longer terms win overlaps. */
export function findTermRanges(text: string, terms: EditorGlossaryTerm[]): TermRange[] {
  const all: TermRange[] = [];
  for (const term of terms) {
    for (const at of findOccurrences(text, term.sourceTerm, term.caseSensitive)) {
      all.push({ from: at, to: at + term.sourceTerm.length, term });
    }
  }
  all.sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from));
  const out: TermRange[] = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r.from < last.to) continue;
    out.push(r);
  }
  return out;
}

/** Terms that occur in the source, once each, in order of appearance. */
export function glossaryHits(source: string, terms: EditorGlossaryTerm[]): EditorGlossaryTerm[] {
  const seen = new Set<string>();
  const out: EditorGlossaryTerm[] = [];
  for (const r of findTermRanges(source, terms)) {
    if (seen.has(r.term.id)) continue;
    seen.add(r.term.id);
    out.push(r.term);
  }
  return out;
}

/** Terms for one target language (language-specific or for all languages). */
export function termsForLanguage(terms: EditorGlossaryTerm[], lang: string): EditorGlossaryTerm[] {
  return terms.filter((t) => !t.languageCode || t.languageCode === lang);
}

/** Same term text under the term's own case rule. */
function sameTerm(text: string, term: EditorGlossaryTerm): boolean {
  return term.caseSensitive
    ? text === term.sourceTerm
    : text.toLowerCase() === term.sourceTerm.toLowerCase();
}

export type GlossarySegment = { text: string; terms: EditorGlossaryTerm[] };

/**
 * ED-13: a (source) text split into plain parts and glossary terms. A term
 * part lists every entry for that term (one per language), so the hint can
 * show all of them. Plain parts have `terms: []`.
 */
export function glossarySegments(text: string, terms: EditorGlossaryTerm[]): GlossarySegment[] {
  const out: GlossarySegment[] = [];
  let at = 0;
  for (const r of findTermRanges(text, terms)) {
    if (r.from > at) out.push({ text: text.slice(at, r.from), terms: [] });
    const part = text.slice(r.from, r.to);
    out.push({ text: part, terms: terms.filter((t) => sameTerm(part, t)) });
    at = r.to;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at), terms: [] });
  return out;
}

/** Hint for one term (what the translation must or must not use), in the UI language. */
export function termHint(t: EditorT, term: EditorGlossaryTerm): string {
  const lang = term.languageCode ?? t('glossaryHint.allLanguages');
  const notes = term.notes ? t('glossaryHint.notes', { notes: term.notes }) : '';
  if (term.kind === 'forbidden') {
    const alt = term.targetTerm ? t('glossaryHint.forbiddenAlt', { target: term.targetTerm }) : '';
    return t('glossaryHint.forbidden', { lang, source: term.sourceTerm, alt, notes });
  }
  const kind = term.kind === 'required' ? t('glossaryRequired') : t('glossaryPreferred');
  return t('glossaryHint.term', { lang, target: term.targetTerm ?? '', kind, notes });
}

/**
 * ED-13 cell warnings for one target value (never blocking):
 * - required: the source contains the term, the translation lacks the
 *   required target term;
 * - forbidden: the translation contains the forbidden term.
 * Pass the terms for this language (see termsForLanguage). Empty values are
 * not checked (the missing translation is its own state).
 */
export function glossaryFindings(
  source: string | undefined,
  value: string,
  terms: EditorGlossaryTerm[],
): LiveFinding[] {
  if (!value.trim()) return [];
  const out: LiveFinding[] = [];
  const seen = new Set<string>();
  for (const t of terms) {
    if (t.kind === 'required' && t.targetTerm) {
      const inSource = findOccurrences(source ?? '', t.sourceTerm, t.caseSensitive).length > 0;
      const used = findOccurrences(value, t.targetTerm, t.caseSensitive).length > 0;
      if (inSource && !used) {
        const id = `required|${t.sourceTerm}|${t.targetTerm}`;
        if (!seen.has(id)) {
          out.push({
            code: 'glossary_required',
            severity: 'warning',
            params: { source: t.sourceTerm, target: t.targetTerm },
          });
        }
        seen.add(id);
      }
    } else if (t.kind === 'forbidden') {
      if (findOccurrences(value, t.sourceTerm, t.caseSensitive).length > 0) {
        const id = `forbidden|${t.sourceTerm}|${t.targetTerm ?? ''}`;
        if (!seen.has(id)) {
          out.push({
            code: 'glossary_forbidden',
            severity: 'warning',
            params: { source: t.sourceTerm, target: t.targetTerm ?? undefined },
          });
        }
        seen.add(id);
      }
    }
  }
  return out;
}

/** Selected text worth adding as a term: trimmed, one line, 1–100 chars. */
export function quickAddTerm(selection: string | null | undefined): string | null {
  const t = (selection ?? '').trim();
  if (!t || t.length > 100 || /[\r\n]/.test(t)) return null;
  return t;
}
