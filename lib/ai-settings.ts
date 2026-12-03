/**
 * Platform-admin AI settings: OpenAI-compatible endpoint, BYOK key, the
 * platform-wide AI translate toggle, and per-request safety limits.
 */
import prisma from '@/lib/prisma';

export const AI_SETTINGS_KEY = 'ai.settings';

export type AiSettings = {
  /** OpenAI-compatible model id, e.g. gpt-4.1-nano or openai/gpt-4.1-nano */
  model: string;
  /**
   * OpenAI-compatible API base URL (must include /v1).
   * Examples: https://api.openai.com/v1 , https://ai-gateway.vercel.sh/v1
   */
  baseUrl: string;
  /** Max keys in one provider request (safety limit). */
  maxKeysPerRequest: number;
  /** Max chars of source JSON in one provider request (safety limit). */
  charBudgetPerRequest: number;
  /** When false, AI translate is rejected platform-wide. */
  enabled: boolean;
  /**
   * UI-only: whether an API key is available (never returned in full).
   * Set by getAiSettingsForAdmin; not persisted.
   */
  apiKeyConfigured?: boolean;
  /** UI-only masked preview of the stored key. */
  apiKeyMasked?: string;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  model: process.env.AI_TRANSLATE_MODEL || 'gpt-4.1-nano',
  baseUrl:
    process.env.OPENAI_BASE_URL || process.env.AI_GATEWAY_BASE_URL || 'https://api.openai.com/v1',
  maxKeysPerRequest: Number(process.env.AI_TRANSLATE_MAX_KEYS || 400) || 400,
  charBudgetPerRequest: Number(process.env.AI_TRANSLATE_CHAR_BUDGET || 90_000) || 90_000,
  enabled: true,
};

export const AI_SECRETS_SETTING_KEY = 'ai.secrets';

let cache: { at: number; value: AiSettings } | null = null;
const CACHE_MS = 30_000;

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/** Normalise stored/posted JSON. Unknown fields are dropped. */
export function parseAiSettings(raw: unknown): AiSettings {
  const d = DEFAULT_AI_SETTINGS;
  if (!isPlainObject(raw)) return { ...d };
  const num = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fb;
  return {
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : d.model,
    baseUrl:
      typeof raw.baseUrl === 'string' && raw.baseUrl.trim()
        ? raw.baseUrl.trim().replace(/\/$/, '')
        : d.baseUrl,
    maxKeysPerRequest: Math.max(1, Math.floor(num(raw.maxKeysPerRequest, d.maxKeysPerRequest))),
    charBudgetPerRequest: Math.max(
      1000,
      Math.floor(num(raw.charBudgetPerRequest, d.charBudgetPerRequest)),
    ),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : d.enabled,
  };
}

export async function getAiSettings(opts?: { fresh?: boolean }): Promise<AiSettings> {
  if (!opts?.fresh && cache && Date.now() - cache.at < CACHE_MS) {
    return cache.value;
  }
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: AI_SETTINGS_KEY },
    });
    const value = parseAiSettings(row?.value ?? null);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    // DB not migrated yet / offline: env defaults
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export async function setAiSettings(
  input: Partial<AiSettings>,
  actorUserId?: string | null,
): Promise<AiSettings> {
  const current = await getAiSettings({ fresh: true });
  const next = parseAiSettings({ ...current, ...input });
  await prisma.platformSetting.upsert({
    where: { key: AI_SETTINGS_KEY },
    create: {
      key: AI_SETTINGS_KEY,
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
export function __resetAiSettingsCache() {
  cache = null;
}

// ─── BYOK API key (encrypted at rest) ─────────────────────────────────────

type AiSecrets = { apiKeyEnc?: string };

export async function getAiApiKey(): Promise<string | null> {
  // Prefer platform BYOK, then env (OpenAI / Vercel AI Gateway).
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: AI_SECRETS_SETTING_KEY },
    });
    const val = (row?.value || {}) as AiSecrets;
    if (val.apiKeyEnc) {
      const { decryptSecret } = await import('@/lib/secrets-crypto');
      return decryptSecret(val.apiKeyEnc);
    }
  } catch {
    /* fall through to env */
  }
  return (
    process.env.OPENAI_API_KEY ||
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_OIDC_TOKEN ||
    null
  );
}

export async function setAiApiKey(
  apiKey: string | null | undefined,
  actorUserId?: string | null,
): Promise<void> {
  if (apiKey === undefined) return; // omit = leave unchanged
  if (apiKey === null || apiKey === '' || apiKey === '***clear***') {
    await prisma.platformSetting.upsert({
      where: { key: AI_SECRETS_SETTING_KEY },
      create: { key: AI_SECRETS_SETTING_KEY, value: {}, updatedBy: actorUserId || null },
      update: { value: {}, updatedBy: actorUserId || null },
    });
    return;
  }
  const { encryptSecret } = await import('@/lib/secrets-crypto');
  const apiKeyEnc = encryptSecret(apiKey.trim());
  await prisma.platformSetting.upsert({
    where: { key: AI_SECRETS_SETTING_KEY },
    create: {
      key: AI_SECRETS_SETTING_KEY,
      value: { apiKeyEnc },
      updatedBy: actorUserId || null,
    },
    update: {
      value: { apiKeyEnc },
      updatedBy: actorUserId || null,
    },
  });
}

export async function getAiSettingsForAdmin(): Promise<AiSettings> {
  const settings = await getAiSettings({ fresh: true });
  let apiKeyConfigured = false;
  let apiKeyMasked = '';
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: AI_SECRETS_SETTING_KEY },
    });
    const val = (row?.value || {}) as AiSecrets;
    if (val.apiKeyEnc) {
      apiKeyConfigured = true;
      const { decryptSecret, maskSecret } = await import('@/lib/secrets-crypto');
      apiKeyMasked = maskSecret(decryptSecret(val.apiKeyEnc));
    } else if (process.env.OPENAI_API_KEY || process.env.AI_GATEWAY_API_KEY) {
      apiKeyConfigured = true;
      apiKeyMasked = 'env:••••';
    }
  } catch {
    /* ignore */
  }
  return { ...settings, apiKeyConfigured, apiKeyMasked };
}
