/**
 * Glossary helpers (Phase 3).
 *
 * Compliance check is intentionally simple — `String.includes` on raw text
 * (caseSensitive honoured). It's a fast guard before write, not a parser.
 */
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
export function filterGlossaryForLang(
  terms: GlossaryTerm[],
  targetLang: string,
): GlossaryTerm[] {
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
 * Quick post-translation compliance check.
 * - forbidden present in target → violation (caseSensitive honoured)
 * - required term absent → violation
 *
 * Empty target text skips required checks (a missing translation cannot
 * satisfy a required term).
 */
export function assertGlossaryCompliance(
  text: string,
  terms: GlossaryTerm[],
): GlossaryComplianceResult {
  const violations: GlossaryViolation[] = [];
  const hasText = text.length > 0;

  for (const t of terms) {
    const cs = t.caseSensitive === true;
    const haystack = cs ? text : text.toLowerCase();
    const needle = cs ? t.sourceTerm : t.sourceTerm.toLowerCase();
    const present = hasText && haystack.includes(needle);

    if (t.kind === 'forbidden' && present) {
      violations.push({
        termId: t.id,
        kind: 'forbidden',
        term: t.sourceTerm,
      });
    } else if (t.kind === 'required' && hasText && t.targetTerm && !present) {
      // Required: the sourceTerm must appear verbatim. We treat the source
      // token as the contract — it's how required brand terms usually work.
      violations.push({
        termId: t.id,
        kind: 'required_missing',
        term: t.sourceTerm,
        expected: t.targetTerm,
      });
    }
  }

  return { ok: violations.length === 0, violations };
}