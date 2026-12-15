import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, findUnique, upsert } = vi.hoisted(() => {
  const rows = new Map<string, unknown>();
  const findUnique = vi.fn(async ({ where }: { where: { key: string } }) => {
    if (!rows.has(where.key)) return null;
    return { value: rows.get(where.key) };
  });
  const upsert = vi.fn(
    async ({
      where,
      create,
      update,
    }: {
      where: { key: string };
      create: { value: unknown };
      update: { value: unknown };
    }) => {
      const value = rows.has(where.key) ? update.value : create.value;
      rows.set(where.key, value);
      return { value };
    },
  );
  return { rows, findUnique, upsert };
});
vi.mock('@/lib/prisma', () => ({
  default: { platformSetting: { findUnique, upsert } },
}));

import { decryptSecret } from '@/lib/secrets-crypto';
import {
  MT_SECRETS_KEY,
  getMtProviderKey,
  mtKeyLast4,
  mtKeyStatus,
  setMtProviderKey,
} from './mt-keys';

const DEEPL = 'deepl-live-key-aaaa';
const GOOGLE = 'google-live-key-bbbb';

beforeEach(() => {
  rows.clear();
  findUnique.mockClear();
  upsert.mockClear();
});

describe('mtKeyLast4', () => {
  it('returns only the last 4 characters, and nothing for a short secret', () => {
    expect(mtKeyLast4(`  ${DEEPL}  `)).toBe('aaaa');
    expect(mtKeyLast4('abcd')).toBe('');
    expect(mtKeyLast4('abc')).toBe('');
    expect(mtKeyLast4(null)).toBe('');
    expect(mtKeyLast4(undefined)).toBe('');
    expect(mtKeyLast4('  ab  ')).toBe('');
  });
});

describe('MT provider keys', () => {
  it('encrypts a key at rest and returns only the last 4 characters', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await setMtProviderKey('deepl', DEEPL, 'user-1');
    await setMtProviderKey('google', GOOGLE, 'user-1');
    const stored = rows.get(MT_SECRETS_KEY) as {
      deepl: { apiKeyEnc: string };
      google: { apiKeyEnc: string };
    };
    expect(stored.deepl.apiKeyEnc).not.toContain(DEEPL);
    expect(decryptSecret(stored.deepl.apiKeyEnc)).toBe(DEEPL);
    expect(decryptSecret(stored.google.apiKeyEnc)).toBe(GOOGLE);
    expect(JSON.stringify(upsert.mock.calls)).not.toContain(DEEPL);
    expect(JSON.stringify(upsert.mock.calls)).not.toContain(GOOGLE);

    const status = await mtKeyStatus();
    expect(status).toEqual({
      deepl: { configured: true, last4: 'aaaa' },
      google: { configured: true, last4: 'bbbb' },
    });
    expect(JSON.stringify(status)).not.toContain(DEEPL);
    expect(JSON.stringify(status)).not.toContain(GOOGLE);
    expect(await getMtProviderKey('deepl')).toBe(DEEPL);
    expect(log).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    log.mockRestore();
    err.mockRestore();
  });

  it('leaves a key unchanged when the value is omitted, and clears one without the other', async () => {
    await setMtProviderKey('deepl', DEEPL);
    await setMtProviderKey('google', GOOGLE);
    await setMtProviderKey('deepl', undefined);
    expect(await getMtProviderKey('deepl')).toBe(DEEPL);
    await setMtProviderKey('google', '');
    expect(await getMtProviderKey('google')).toBeNull();
    expect(await getMtProviderKey('deepl')).toBe(DEEPL);
    await setMtProviderKey('deepl', null);
    expect(await getMtProviderKey('deepl')).toBeNull();
    await setMtProviderKey('deepl', DEEPL);
    await setMtProviderKey('deepl', '***clear***');
    expect(await getMtProviderKey('deepl')).toBeNull();
  });

  it('returns null when nothing is stored, the ciphertext is junk, or the row is not an object', async () => {
    expect(await getMtProviderKey('deepl')).toBeNull();
    expect(await mtKeyStatus()).toEqual({
      deepl: { configured: false, last4: '' },
      google: { configured: false, last4: '' },
    });
    rows.set(MT_SECRETS_KEY, null);
    expect(await getMtProviderKey('deepl')).toBeNull();
    rows.set(MT_SECRETS_KEY, []);
    expect(await getMtProviderKey('google')).toBeNull();
    rows.set(MT_SECRETS_KEY, { deepl: { apiKeyEnc: 'not-a-real-ciphertext' }, google: 'nope' });
    expect(await getMtProviderKey('deepl')).toBeNull();
    expect(await getMtProviderKey('google')).toBeNull();
  });

  it('ignores a whitespace-only key by clearing it', async () => {
    await setMtProviderKey('deepl', DEEPL);
    await setMtProviderKey('deepl', '   ');
    expect(await getMtProviderKey('deepl')).toBeNull();
  });
});
