/**
 * Editor v2 glossary matching (ED-9 hits, ED-13 underline + checks).
 * Terms match on word boundaries (letters/digits around them stop a match);
 * the caseSensitive flag is honoured.
 */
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
