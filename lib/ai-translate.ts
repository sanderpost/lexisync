import { createHash } from 'crypto';
import OpenAI from 'openai';

export const AI_TRANSLATE_COOLDOWN_MS = 60_000;

/**
 * Soft per-request key count hint. Real batching uses character budget
 * (`AI_TRANSLATE_CHAR_BUDGET`) so one gateway call can carry a large JSON map.
 */
export const AI_TRANSLATE_MAX_KEYS = Number(process.env.AI_TRANSLATE_MAX_KEYS || 400) || 400;

/**
 * Max UTF-8 chars of the source JSON payload per gateway request.
 * ~100k leaves headroom under typical 128k context with system prompt + output.
 */
export const AI_TRANSLATE_CHAR_BUDGET =
  Number(process.env.AI_TRANSLATE_CHAR_BUDGET || 90_000) || 90_000;

/** Prefer gateway-friendly small model; override with AI_TRANSLATE_MODEL */
export const AI_MODEL = process.env.AI_TRANSLATE_MODEL || 'openai/gpt-4.1-nano';

export function hashSource(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 32);
}

async function getOpenAIClient(settings: { baseUrl: string }) {
  const { getAiApiKey } = await import('@/lib/ai-settings');
  const apiKey = await getAiApiKey();
  if (!apiKey) {
    throw new Error(
      'No OpenAI-compatible API key configured. Set one in Platform admin → AI settings (BYOK), or set OPENAI_API_KEY / AI_GATEWAY_API_KEY.',
    );
  }
  const baseURL = (
    settings.baseUrl ||
    process.env.OPENAI_BASE_URL ||
    process.env.AI_GATEWAY_BASE_URL ||
    'https://api.openai.com/v1'
  ).replace(/\/$/, '');
  return new OpenAI({ apiKey, baseURL });
}

const SYSTEM_PROMPT = `You are a professional localization engine for product UI and developer tooling (LexiSync TMS).

Goals:
- Produce natural, native-sounding translations for the target locale(s).
- Preserve meaning, tone, and register of the source (UI labels stay short; body copy stays clear).
- NEVER translate or alter placeholders, ICU/i18next interpolations, or code-like tokens.
  Keep exactly as-is: {{name}}, {count}, %s, %d, $t(...), <0>, </0>, &nbsp;, HTML tags, markdown, URLs, emails, file paths, env vars, API keys patterns (sk_, pub_), brand names when they are product names (LexiSync, GitHub, Stripe) unless the source already localizes them.
- Preserve punctuation, emoji, and leading/trailing whitespace when intentional.
- Keep capitalization style of UI strings (Title Case vs sentence case) appropriate for the target locale conventions.
- Do not add explanations, quotes around the whole string, or extra keys.
- If a source is an identifier-like technical term with no user-facing meaning, keep it.

Output rules:
- Respond with a single JSON object only (no markdown fences, no prose).
- Follow the exact output shape requested in the user message.
- Values are the translated strings only.`;

export type TranslateItem = {
  key: string;
  source: string;
  /** Optional per-key context (key, namespace, description, max length). */
  context?: string;
};

/** Context block for the user prompt; only keys that carry context. */
function contextBlock(items: TranslateItem[]): string | null {
  const ctx: Record<string, string> = {};
  for (const it of items) if (it.context) ctx[it.key] = it.context;
  if (!Object.keys(ctx).length) return null;
  return `Context per key (do not translate; respect max length):\n${JSON.stringify(ctx)}`;
}

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  model: string;
};

export type AiTranslateBatchResult = {
  translations: Record<string, string>;
  usage: AiUsage;
};

export type AiTranslateMultiResult = {
  /** key → languageCode → text */
  translations: Record<string, Record<string, string>>;
  usage: AiUsage;
};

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

function usageFromCompletion(
  completion: {
    usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
    model?: string;
  },
  fallbackModel: string,
): AiUsage {
  return {
    inputTokens: completion.usage?.prompt_tokens ?? 0,
    outputTokens: completion.usage?.completion_tokens ?? 0,
    model: completion.model || fallbackModel,
  };
}

/**
 * Split items into gateway-sized chunks by JSON character budget + key cap.
 * Prefer one large request over many tiny ones (gateway + latency).
 */
export function chunkTranslateItems(
  items: TranslateItem[],
  opts?: { charBudget?: number; maxKeys?: number },
): TranslateItem[][] {
  const charBudget = opts?.charBudget ?? AI_TRANSLATE_CHAR_BUDGET;
  const maxKeys = opts?.maxKeys ?? AI_TRANSLATE_MAX_KEYS;
  const chunks: TranslateItem[][] = [];
  let cur: TranslateItem[] = [];
  let curChars = 2; // {}

  for (const it of items) {
    const pieceChars =
      JSON.stringify(it.key).length +
      JSON.stringify(it.source).length +
      2 + // : ,
      (it.context ? JSON.stringify(it.context).length + JSON.stringify(it.key).length + 2 : 0);
    const overflow =
      cur.length > 0 && (cur.length >= maxKeys || curChars + pieceChars > charBudget);
    if (overflow) {
      chunks.push(cur);
      cur = [];
      curChars = 2;
    }
    cur.push(it);
    curChars += pieceChars;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

async function gatewayChat(
  userPrompt: string,
  systemExtras?: string,
): Promise<{
  content: string;
  usage: AiUsage;
}> {
  const { getAiSettings } = await import('@/lib/ai-settings');
  const settings = await getAiSettings();
  if (!settings.enabled) {
    throw new Error('AI translate is disabled by platform admin');
  }
  const model = settings.model || AI_MODEL;
  const client = await getOpenAIClient(settings);
  let completion;
  try {
    completion = await client.chat.completions.create({
      model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: systemExtras ? `${SYSTEM_PROMPT}\n\n${systemExtras}` : SYSTEM_PROMPT,
        },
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
  return {
    content: completion.choices[0]?.message?.content || '{}',
    usage: usageFromCompletion(completion, model),
  };
}

/**
 * Batch-translate flat key→source map into ONE target language via Vercel AI Gateway.
 * Does NOT send `response_format` (gateway rejects it on several models).
 */
export async function aiTranslateBatch(opts: {
  items: TranslateItem[];
  sourceLang: string;
  targetLang: string;
  productContext?: string;
}): Promise<AiTranslateBatchResult> {
  const { items, sourceLang, targetLang, productContext } = opts;
  if (!items.length) {
    return {
      translations: {},
      usage: { inputTokens: 0, outputTokens: 0, model: AI_MODEL },
    };
  }

  const payload: Record<string, string> = {};
  for (const it of items) payload[it.key] = it.source;

  const userPrompt = [
    `Source language (BCP-47): ${sourceLang}`,
    `Target language (BCP-47): ${targetLang}`,
    productContext ? `Product context: ${productContext}` : null,
    contextBlock(items),
    'Translate each value. Return ONLY a JSON object with the same keys (no markdown).',
    JSON.stringify(payload),
  ]
    .filter(Boolean)
    .join('\n\n');

  const { content, usage } = await gatewayChat(userPrompt);
  const obj = parseJsonObject(content);

  const translations: Record<string, string> = {};
  for (const it of items) {
    const v = obj[it.key];
    if (typeof v === 'string' && v.length) translations[it.key] = v;
  }
  return { translations, usage };
}

/**
 * Translate the same sources into MANY target languages in one gateway call.
 * Output shape: { [key]: { [lang]: translated } }
 */
export async function aiTranslateBatchMulti(opts: {
  items: TranslateItem[];
  sourceLang: string;
  targetLangs: string[];
  productContext?: string;
}): Promise<AiTranslateMultiResult> {
  const { items, sourceLang, targetLangs, productContext } = opts;
  const langs = [...new Set(targetLangs.map((l) => l.toLowerCase()).filter(Boolean))];
  if (!items.length || !langs.length) {
    return {
      translations: {},
      usage: { inputTokens: 0, outputTokens: 0, model: AI_MODEL },
    };
  }

  const payload: Record<string, string> = {};
  for (const it of items) payload[it.key] = it.source;

  const userPrompt = [
    `Source language (BCP-47): ${sourceLang}`,
    `Target languages (BCP-47): ${langs.join(', ')}`,
    productContext ? `Product context: ${productContext}` : null,
    'Translate each source value into EVERY target language.',
    'Return ONLY a JSON object: { "<key>": { "<lang>": "<translation>", ... }, ... }',
    'Every input key must appear. Every target language must appear under each key.',
    JSON.stringify(payload),
  ]
    .filter(Boolean)
    .join('\n\n');

  const { content, usage } = await gatewayChat(userPrompt);
  const obj = parseJsonObject(content);

  const translations: Record<string, Record<string, string>> = {};
  for (const it of items) {
    const row = obj[it.key];
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const byLang: Record<string, string> = {};
    for (const lang of langs) {
      const v = (row as Record<string, unknown>)[lang];
      if (typeof v === 'string' && v.length) byLang[lang] = v;
    }
    if (Object.keys(byLang).length) translations[it.key] = byLang;
  }
  return { translations, usage };
}

/**
 * Back-compat helper: returns only the map (drops usage). Prefer aiTranslateBatch.
 */
export async function aiTranslateBatchMap(
  opts: Parameters<typeof aiTranslateBatch>[0],
): Promise<Record<string, string>> {
  const r = await aiTranslateBatch(opts);
  return r.translations;
}

/**
 * Editor v2 (ED-10): one key × one language with a prepared user prompt
 * (see lib/editor-v2/ai-assist). Uses the platform AI settings (BYOK key,
 * model, base URL, enabled toggle) exactly like the batch path.
 */
export async function aiTranslateSingle(opts: {
  userPrompt: string;
  systemExtras?: string;
}): Promise<{ content: string; usage: AiUsage }> {
  return gatewayChat(opts.userPrompt, opts.systemExtras);
}
