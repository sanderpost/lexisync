/**
 * Platform machine-translation keys (P2-06).
 *
 * Stored on the existing PlatformSetting table (no migration), encrypted
 * with the same helper as the OpenAI key. Callers that answer an API
 * request use `mtKeyStatus`, which exposes only the last 4 characters.
 */
import prisma from '@/lib/prisma';

export const MT_SECRETS_KEY = 'mt.secrets';
export const MT_KEY_PROVIDERS = ['deepl', 'google'] as const;
export type MtKeyProvider = (typeof MT_KEY_PROVIDERS)[number];

type StoredSecrets = {
  deepl?: { apiKeyEnc?: string };
  google?: { apiKeyEnc?: string };
};

export type MtKeyStatus = { configured: boolean; last4: string };

/** Last 4 characters, or empty when the secret is too short to reveal a suffix. */
export function mtKeyLast4(secret: string | null | undefined): string {
  const trimmed = secret?.trim() ?? '';
  if (trimmed.length <= 4) return '';
  return trimmed.slice(-4);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readStored(value: unknown): StoredSecrets {
  if (!isPlainObject(value)) return {};
  const out: StoredSecrets = {};
  for (const id of MT_KEY_PROVIDERS) {
    const row = value[id];
    if (!isPlainObject(row)) continue;
    if (typeof row.apiKeyEnc === 'string' && row.apiKeyEnc) out[id] = { apiKeyEnc: row.apiKeyEnc };
  }
  return out;
}

async function readSecrets(): Promise<StoredSecrets> {
  const row = await prisma.platformSetting.findUnique({ where: { key: MT_SECRETS_KEY } });
  return readStored(row?.value);
}

export async function getMtProviderKey(id: MtKeyProvider): Promise<string | null> {
  try {
    const enc = (await readSecrets())[id]?.apiKeyEnc;
    if (!enc) return null;
    const { decryptSecret } = await import('@/lib/secrets-crypto');
    const plain = decryptSecret(enc).trim();
    return plain || null;
  } catch {
    return null;
  }
}

/**
 * Write, or clear, one provider key. `undefined` leaves it unchanged.
 * `null`, `''` and `***clear***` remove it. The plaintext is encrypted
 * before it is written and is not logged.
 */
export async function setMtProviderKey(
  id: MtKeyProvider,
  apiKey: string | null | undefined,
  actorUserId?: string | null,
): Promise<void> {
  if (apiKey === undefined) return;
  const current = await readSecrets();
  const next: StoredSecrets = { ...current };
  if (apiKey === null || apiKey.trim() === '' || apiKey === '***clear***') {
    delete next[id];
  } else {
    const { encryptSecret } = await import('@/lib/secrets-crypto');
    next[id] = { apiKeyEnc: encryptSecret(apiKey.trim()) };
  }
  await prisma.platformSetting.upsert({
    where: { key: MT_SECRETS_KEY },
    create: { key: MT_SECRETS_KEY, value: next, updatedBy: actorUserId || null },
    update: { value: next, updatedBy: actorUserId || null },
  });
}

/** Admin view: configured flag and the last 4 characters. Never the key. */
export async function mtKeyStatus(): Promise<Record<MtKeyProvider, MtKeyStatus>> {
  const out = {
    deepl: { configured: false, last4: '' },
    google: { configured: false, last4: '' },
  };
  for (const id of MT_KEY_PROVIDERS) {
    const key = await getMtProviderKey(id);
    if (key) out[id] = { configured: true, last4: mtKeyLast4(key) };
  }
  return out;
}
