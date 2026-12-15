import { EDITOR_NS } from '@/lib/editor-v2/i18n';

type Translate = (key: string, options: Record<string, unknown>) => string;

/**
 * Text of a "check glossary term" quality issue (code glossary_inflection),
 * from the bundled editor copy so it is Dutch without a published catalog.
 * Null when the issue has no term details (older rows): show its message.
 */
export function glossaryInflectionText(
  t: Translate,
  meta: { terms?: { expected?: string; found?: string }[] } | null | undefined,
): string | null {
  const term = meta?.terms?.[0];
  if (!term) return null;
  return t('qualityIssue.glossary_inflection', {
    ns: EDITOR_NS,
    expected: term.expected ?? '',
    found: term.found ?? '',
  });
}
