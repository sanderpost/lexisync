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
