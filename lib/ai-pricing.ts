/**
 * Platform-admin configurable AI token pricing.
 * Used for cost estimates, ledger cents, and request gating.
 */
import prisma from '@/lib/prisma';

export const AI_PRICING_SETTING_KEY = 'ai.pricing';

export type AiPricingConfig = {
  /** Gateway model id, e.g. openai/gpt-4.1-nano */
  model: string;
  /** USD per 1M input tokens */
  inputUsdPerMTok: number;
  /** USD per 1M output tokens */
  outputUsdPerMTok: number;
  /** Soft max keys in one gateway JSON body */
  maxKeysPerRequest: number;
  /** Soft max chars of source JSON per gateway call */
  charBudgetPerRequest: number;
  /** When false, AI translate jobs are rejected platform-wide */
  enabled: boolean;
};

export const DEFAULT_AI_PRICING: AiPricingConfig = {
  model: process.env.AI_TRANSLATE_MODEL || 'openai/gpt-4.1-nano',
  inputUsdPerMTok: Number(process.env.AI_INPUT_USD_PER_MTOK || 0.1) || 0.1,
  outputUsdPerMTok: Number(process.env.AI_OUTPUT_USD_PER_MTOK || 0.4) || 0.4,
  maxKeysPerRequest: Number(process.env.AI_TRANSLATE_MAX_KEYS || 400) || 400,
  charBudgetPerRequest: Number(process.env.AI_TRANSLATE_CHAR_BUDGET || 90_000) || 90_000,
  enabled: true,
};

let cache: { at: number; value: AiPricingConfig } | null = null;
const CACHE_MS = 30_000;

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export function parseAiPricing(raw: unknown): AiPricingConfig {
  const d = DEFAULT_AI_PRICING;
  if (!isPlainObject(raw)) return { ...d };
  const num = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fb;
  return {
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : d.model,
    inputUsdPerMTok: num(raw.inputUsdPerMTok, d.inputUsdPerMTok),
    outputUsdPerMTok: num(raw.outputUsdPerMTok, d.outputUsdPerMTok),
    maxKeysPerRequest: Math.max(1, Math.floor(num(raw.maxKeysPerRequest, d.maxKeysPerRequest))),
    charBudgetPerRequest: Math.max(
      1000,
      Math.floor(num(raw.charBudgetPerRequest, d.charBudgetPerRequest)),
    ),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : d.enabled,
  };
}

export async function getAiPricing(opts?: { fresh?: boolean }): Promise<AiPricingConfig> {
  if (!opts?.fresh && cache && Date.now() - cache.at < CACHE_MS) {
    return cache.value;
  }
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: AI_PRICING_SETTING_KEY },
    });
    const value = parseAiPricing(row?.value ?? null);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    // DB not migrated yet / offline — env defaults
    return { ...DEFAULT_AI_PRICING };
  }
}

export async function setAiPricing(
  input: Partial<AiPricingConfig>,
  actorUserId?: string | null,
): Promise<AiPricingConfig> {
  const current = await getAiPricing({ fresh: true });
  const next = parseAiPricing({ ...current, ...input });
  await prisma.platformSetting.upsert({
    where: { key: AI_PRICING_SETTING_KEY },
    create: {
      key: AI_PRICING_SETTING_KEY,
      value: next,
      updatedBy: actorUserId || null,
    },
    update: {
      value: next,
      updatedBy: actorUserId || null,
    },
  });
  cache = { at: Date.now(), value: next };
  return next;
}

/** Clear in-process cache (tests). */
export function __resetAiPricingCache() {
  cache = null;
}

export function estimateCostCentsWithPricing(
  inputTokens: number,
  outputTokens: number,
  pricing: Pick<AiPricingConfig, 'inputUsdPerMTok' | 'outputUsdPerMTok'>,
): number {
  const usd =
    (inputTokens / 1_000_000) * pricing.inputUsdPerMTok +
    (outputTokens / 1_000_000) * pricing.outputUsdPerMTok;
  if (inputTokens <= 0 && outputTokens <= 0) return 0;
  return Math.max(1, Math.ceil(usd * 100));
}

/**
 * Rough pre-flight estimate for a batch of short UI strings.
 * ~40 input tokens/key + ~30 output tokens/key (tunable later).
 */
export function estimateBatchCostCentsWithPricing(
  itemCount: number,
  pricing: Pick<AiPricingConfig, 'inputUsdPerMTok' | 'outputUsdPerMTok'>,
  opts?: { inputTokPerKey?: number; outputTokPerKey?: number },
): number {
  if (itemCount <= 0) return 0;
  const inPer = opts?.inputTokPerKey ?? 40;
  const outPer = opts?.outputTokPerKey ?? 30;
  return estimateCostCentsWithPricing(itemCount * inPer, itemCount * outPer, pricing);
}
