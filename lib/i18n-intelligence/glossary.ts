/**
 * Glossary helpers (Phase 3).
 *
 * The compliance check matches terms on word boundaries (caseSensitive
 * honoured), exactly like the editor. It's a fast guard, not a parser.
 */
import { findOccurrences } from '@/lib/editor-v2/glossary';
import type { GlossaryTerm } from './types';

export type GlossaryViolation = {
  termId: string;
  kind: 'forbidden' | 'required_missing';
  term: string;
  expected?: string | null;
};

export type GlossaryComplianceResult = {
  ok: boolean;
  violations: GlossaryViolation[];
};

/** Filter a glossary to terms applicable for the given target language. */
export function filterGlossaryForLang(terms: GlossaryTerm[], targetLang: string): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  for (const t of terms) {
    if (t.enabled === false) continue;
    if (t.languageCode && t.languageCode !== targetLang) continue;
    out.push(t);
  }
  return out;
}

/** Render terms into a prompt-ready block. Empty list → empty string. */
export function glossaryToPromptBlock(terms: GlossaryTerm[]): string {
  if (!terms.length) return '';
  const lines: string[] = ['Glossary:'];
  for (const t of terms) {
    if (t.kind === 'forbidden') {
      lines.push(`- ${t.sourceTerm} (forbidden)`);
    } else if (t.kind === 'required') {
      const cs = t.caseSensitive ? ', case-sensitive' : '';
      lines.push(`- ${t.sourceTerm} → ${t.targetTerm ?? ''} (required${cs})`);
    } else {
      // preferred
      lines.push(`- ${t.sourceTerm} → ${t.targetTerm ?? ''} (preferred)`);
    }
  }
  return lines.join('\n');
}

/**
 * Post-translation compliance check, same semantics as the editor (ED-13,
 * lib/editor-v2/glossary.ts) and the same word-boundary matching:
 * - required: when the source contains the source term, the target must
 *   contain the required target term → otherwise `required_missing`;
 * - forbidden: the target contains the term → `forbidden`;
 * - preferred: hint only, never a violation.
 * caseSensitive is honoured on both sides. An empty target is not checked
 * (a missing translation is its own state).
 */
export function assertGlossaryCompliance(
  text: string,
  terms: GlossaryTerm[],
  source: string,
): GlossaryComplianceResult {
  const violations: GlossaryViolation[] = [];
  if (!text.trim()) return { ok: true, violations };

  for (const t of terms) {
    const cs = t.caseSensitive === true;
    if (t.kind === 'forbidden') {
      if (findOccurrences(text, t.sourceTerm, cs).length > 0) {
        violations.push({ termId: t.id, kind: 'forbidden', term: t.sourceTerm });
      }
    } else if (t.kind === 'required' && t.targetTerm) {
      const inSource = findOccurrences(source, t.sourceTerm, cs).length > 0;
      if (inSource && findOccurrences(text, t.targetTerm, cs).length === 0) {
        violations.push({
          termId: t.id,
          kind: 'required_missing',
          term: t.sourceTerm,
          expected: t.targetTerm,
        });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

// ─── Inflection-only glossary mismatches (DEV-30) ───────────────────────

/** A required term that is missing exactly, but present in an inflected form. */
export type GlossaryInflection = {
  termId: string;
  term: string;
  expected: string;
  /** What the translation has instead, as written. */
  found: string;
};

export type GlossaryVerdict =
  | { kind: 'ok' }
  /** Every violation is a required term in an inflected or re-cased form. */
  | { kind: 'inflection'; inflections: GlossaryInflection[] }
  | { kind: 'violation'; violations: GlossaryViolation[] };

const WORD_RE = /[\p{L}\p{N}_]+/gu;

/**
 * Is `candidate` an inflected or re-cased form of the single word `base`?
 *
 * Deliberately conservative (a false "yes" saves text a reviewer then checks,
 * a false "no" only means the next provider is tried):
 * - case is ignored (Afrekenen / afrekenen / AFREKENEN);
 * - words under 5 letters only match in another case, because a short stem
 *   matches too many unrelated words (app / appel);
 * - 5 to 9 letters: the last 2 letters of the term may change, 10 or more:
 *   the last 3 (gebruiker → gebruikers, bestand → bestanden);
 * - the candidate keeps that stem as a prefix and is at most 3 letters
 *   longer than the term, so it cannot be a different, longer word.
 * Vowel changes inside the stem (stad → steden) are not recognised.
 */
export function isInflectedForm(candidate: string, base: string): boolean {
  const a = Array.from(candidate.toLowerCase());
  const b = Array.from(base.toLowerCase());
  if (a.join('') === b.join('')) return true;
  if (b.length < 5) return false;
  const cut = b.length >= 10 ? 3 : 2;
  const stem = b.slice(0, b.length - cut);
  if (a.length < stem.length || a.length > b.length + 3) return false;
  return stem.every((ch, i) => a[i] === ch);
}

/**
 * First place where `term` appears in `text` with every word inflected or
 * re-cased and the separators between the words identical, or null. Matches
 * on whole words only.
 */
export function findInflectedOccurrence(text: string, term: string): string | null {
  const wanted = Array.from(term.matchAll(WORD_RE)).map((m) => ({ word: m[0], at: m.index! }));
  if (!wanted.length) return null;
  const have = Array.from(text.matchAll(WORD_RE)).map((m) => ({ word: m[0], at: m.index! }));
  const gaps = wanted
    .slice(1)
    .map((w, i) => term.slice(wanted[i].at + wanted[i].word.length, w.at));
  for (let start = 0; start + wanted.length <= have.length; start++) {
    let ok = true;
    for (let j = 0; j < wanted.length && ok; j++) {
      const w = have[start + j];
      if (!isInflectedForm(w.word, wanted[j].word)) ok = false;
      if (ok && j > 0) {
        const prev = have[start + j - 1];
        if (text.slice(prev.at + prev.word.length, w.at) !== gaps[j - 1]) ok = false;
      }
    }
    if (ok) {
      const last = have[start + wanted.length - 1];
      return text.slice(have[start].at, last.at + last.word.length);
    }
  }
  return null;
}

/**
 * Like assertGlossaryCompliance, but tells an inflection-only mismatch apart
 * from a real violation. "Inflection-only" means: there is at least one
 * violation, all of them are `required_missing`, and for each the required
 * target term is present in an inflected or re-cased form (see
 * isInflectedForm). A forbidden term, or a required term with nothing like
 * it in the text, is a real violation.
 */
export function classifyGlossaryCompliance(
  text: string,
  terms: GlossaryTerm[],
  source: string,
): GlossaryVerdict {
  const result = assertGlossaryCompliance(text, terms, source);
  if (result.ok) return { kind: 'ok' };
  const inflections: GlossaryInflection[] = [];
  for (const v of result.violations) {
    if (v.kind !== 'required_missing' || !v.expected) {
      return { kind: 'violation', violations: result.violations };
    }
    const found = findInflectedOccurrence(text, v.expected);
    if (!found) return { kind: 'violation', violations: result.violations };
    inflections.push({ termId: v.termId, term: v.term, expected: v.expected, found });
  }
  return { kind: 'inflection', inflections };
}
