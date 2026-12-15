/**
 * Editor v2 single-key AI suggestion (ED-10): prompt building, output
 * parsing and validation. The gateway call itself lives in lib/ai-translate.
 */
import { placeholders } from '@/lib/quality-checks';
import { numberSuggestions, type Suggestion } from './assist';
import { liveChecks } from './live-checks';

const PLURAL_RE = /_(?:ordinal_)?(zero|one|two|few|many|other)$/;

/** i18next plural category from a suffix key (save_one → one), else null. */
export function pluralCategory(identifier: string): string | null {
  return PLURAL_RE.exec(identifier)?.[1] ?? null;
}

export type SingleKeyPromptInput = {
  sourceLang: string;
  targetLang: string;
  source: string;
  identifier: string;
  namespace?: string | null;
  description?: string | null;
  maxLength?: number | null;
  /** Neighbouring keys in the same namespace with their source text. */
  neighbors?: { identifier: string; source: string }[];
};

/** User prompt for one key × one language; the answer is {"translation": "..."}. */
export function buildSingleKeyPrompt(input: SingleKeyPromptInput): string {
  const ph = [...new Set(placeholders(input.source))];
  const plural = pluralCategory(input.identifier);
  const lines = [
    `Source language (BCP-47): ${input.sourceLang}`,
    `Target language (BCP-47): ${input.targetLang}`,
    `Key: ${input.identifier}`,
    input.namespace ? `Namespace: ${input.namespace}` : null,
    input.description ? `Description (context from the developer): ${input.description}` : null,
    input.maxLength ? `Maximum length: ${input.maxLength} characters` : null,
    plural
      ? `Plural category: ${plural} (translate for this CLDR category of the target language)`
      : null,
    ph.length ? `Placeholders that must appear unchanged: ${ph.join(', ')}` : null,
    input.neighbors?.length
      ? `Neighbouring keys (context only, do not translate):\n${input.neighbors
          .map((n) => `- ${n.identifier}: ${JSON.stringify(n.source)}`)
          .join('\n')}`
      : null,
    'Translate the source text. Return ONLY a JSON object: {"translation": "<text>"} (no markdown).',
    `Source text: ${JSON.stringify(input.source)}`,
  ];
  return lines.filter(Boolean).join('\n\n');
}

/** Read {"translation": "..."} from the model output; null when unusable. */
export function parseSingleTranslation(content: string): string | null {
  const trimmed = content.trim();
  const m = trimmed.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const obj = JSON.parse(m[0]) as { translation?: unknown };
    return typeof obj?.translation === 'string' && obj.translation.length ? obj.translation : null;
  } catch {
    return null;
  }
}

/** The AI suggestion with quality-check findings (errors are shown, never hidden). */
export function aiSuggestion(opts: {
  text: string;
  source: string;
  model: string;
  provider?: 'deepl' | 'google' | 'ai-gateway';
  maxLength?: number | null;
}): Omit<Suggestion, 'n'> {
  const findings = liveChecks({
    source: opts.source,
    value: opts.text,
    isSource: false,
    maxLength: opts.maxLength,
  });
  return {
    kind: 'ai',
    text: opts.text,
    score: 0,
    findings: findings.length ? findings : undefined,
    pick: opts.provider
      ? { kind: 'ai', model: opts.model, provider: opts.provider }
      : { kind: 'ai', model: opts.model },
  };
}

/** Merge client-held AI suggestions (one per provider) into the server list. */
export function withAiSuggestions(
  list: Suggestion[],
  ai: Omit<Suggestion, 'n'>[] | null | undefined,
): Suggestion[] {
  if (!ai?.length) return list;
  const rest = list.filter((s) => s.kind !== 'ai').map(({ n: _n, ...s }) => s);
  return numberSuggestions([...rest, ...ai]);
}

/** Merge one client-held AI suggestion into the server list and renumber. */
export function withAiSuggestion(
  list: Suggestion[],
  ai: Omit<Suggestion, 'n'> | null | undefined,
): Suggestion[] {
  if (!ai) return list;
  return withAiSuggestions(list, [ai]);
}
