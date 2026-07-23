import { createHash } from 'crypto';
import OpenAI from 'openai';

export const AI_TRANSLATE_COOLDOWN_MS = 60_000;
export const AI_TRANSLATE_MAX_KEYS = 80;
/** Prefer gateway-friendly small model; override with AI_TRANSLATE_MODEL */
export const AI_MODEL = process.env.AI_TRANSLATE_MODEL || 'openai/gpt-4.1-nano';

export function hashSource(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 32);
}

function getGatewayClient() {
  const apiKey =
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_OIDC_TOKEN ||
    process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'AI Gateway not configured. Set AI_GATEWAY_API_KEY (or deploy on Vercel with AI Gateway).'
    );
  }
  return new OpenAI({
    apiKey,
    baseURL: process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1',
  });
}

const SYSTEM_PROMPT = `You are a professional localization engine for product UI and developer tooling (LexiSync TMS).

Goals:
- Produce natural, native-sounding translations for the target locale.
- Preserve meaning, tone, and register of the source (UI labels stay short; body copy stays clear).
- NEVER translate or alter placeholders, ICU/i18next interpolations, or code-like tokens.
  Keep exactly as-is: {{name}}, {count}, %s, %d, $t(...), <0>, </0>, &nbsp;, HTML tags, markdown, URLs, emails, file paths, env vars, API keys patterns (sk_, pub_), brand names when they are product names (LexiSync, GitHub, Stripe) unless the source already localizes them.
- Preserve punctuation, emoji, and leading/trailing whitespace when intentional.
- Keep capitalization style of UI strings (Title Case vs sentence case) appropriate for the target locale conventions.
- Do not add explanations, quotes around the whole string, or extra keys.
- If a source is an identifier-like technical term with no user-facing meaning, keep it.

Output rules:
- Respond with a single JSON object only (no markdown fences, no prose).
- Keys must match the input keys exactly.
- Values are the translated strings only.`;

export type TranslateItem = { key: string; source: string };

function parseJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* fall through */
  }
  const m = trimmed.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI returned non-JSON translation payload');
  const parsed = JSON.parse(m[0]);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI returned invalid translation object');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Batch-translate flat key→source map into target language via Vercel AI Gateway.
 *
 * Note: do NOT send OpenAI `response_format` — Vercel AI Gateway rejects it
 * with 400 Invalid input (param: response_format) for several models.
 */
export async function aiTranslateBatch(opts: {
  items: TranslateItem[];
  sourceLang: string;
  targetLang: string;
  productContext?: string;
}): Promise<Record<string, string>> {
  const { items, sourceLang, targetLang, productContext } = opts;
  if (!items.length) return {};

  const client = getGatewayClient();
  const payload: Record<string, string> = {};
  for (const it of items) payload[it.key] = it.source;

  const userPrompt = [
    `Source language (BCP-47): ${sourceLang}`,
    `Target language (BCP-47): ${targetLang}`,
    productContext ? `Product context: ${productContext}` : null,
    'Translate each value. Return ONLY a JSON object with the same keys (no markdown).',
    JSON.stringify(payload),
  ]
    .filter(Boolean)
    .join('\n\n');

  let completion;
  try {
    completion = await client.chat.completions.create({
      model: AI_MODEL,
      temperature: 0.2,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    });
  } catch (e: unknown) {
    const err = e as {
      status?: number;
      message?: string;
      error?: { message?: string; param?: string };
    };
    const detail =
      err?.error?.message ||
      err?.message ||
      (e instanceof Error ? e.message : 'AI Gateway request failed');
    const param = err?.error?.param ? ` (param: ${err.error.param})` : '';
    throw new Error(`AI Gateway error${param}: ${detail}`);
  }

  const raw = completion.choices[0]?.message?.content || '{}';
  const obj = parseJsonObject(raw);

  const out: Record<string, string> = {};
  for (const it of items) {
    const v = obj[it.key];
    if (typeof v === 'string' && v.length) {
      out[it.key] = v;
    }
  }
  return out;
}
