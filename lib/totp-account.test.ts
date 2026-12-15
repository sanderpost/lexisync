import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  base32Encode,
  hashGeneratedRecoveryCode,
  hotp,
  openTotpSecret,
  sealTotpSecret,
} from './totp';

const db: any = {
  user: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  totpRecoveryCode: { deleteMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(async (fn: any) => fn(db)),
};
vi.mock('@/lib/prisma', () => ({ default: db }));

const account = await import('./totp-account');

const RFC_KEY = Buffer.from('12345678901234567890', 'ascii');
const SECRET = base32Encode(RFC_KEY);
const NOW = 59_000;
const CODE = hotp(RFC_KEY, Math.floor(59 / 30));

beforeEach(() => {
  vi.clearAllMocks();
  db.user.update.mockResolvedValue({});
  db.user.updateMany.mockResolvedValue({ count: 1 });
  db.totpRecoveryCode.deleteMany.mockResolvedValue({ count: 0 });
  db.totpRecoveryCode.createMany.mockResolvedValue({ count: 10 });
  db.totpRecoveryCode.updateMany.mockResolvedValue({ count: 1 });
});

describe('TOTP account (P2-08)', () => {
  it('reports whether two-factor is on', async () => {
    db.user.findUnique.mockResolvedValueOnce(null);
    expect(await account.totpStatus('u1')).toEqual({ enabled: false });
    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null });
    expect(await account.totpStatus('u1')).toEqual({ enabled: false });
    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: new Date(NOW) });
    expect(await account.totpStatus('u1')).toEqual({ enabled: true });
  });

  it('seals a new secret and returns a QR once', async () => {
    db.user.findUnique.mockResolvedValueOnce(null);
    expect(await account.beginTotpSetup('missing', 'a@b.nl')).toEqual({ error: 'unauthorized' });

    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: new Date(NOW) });
    expect(await account.beginTotpSetup('u1', 'a@b.nl')).toEqual({ error: 'already_enabled' });

    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null });
    const started = await account.beginTotpSetup('u1', 'a@b.nl');
    if ('error' in started) throw new Error(started.error);
    expect(started.otpauth).toContain(started.secret);
    expect(started.qrSvg.startsWith('<svg')).toBe(true);
    expect(started.qrSvg).not.toContain(started.secret);
    const stored = db.user.update.mock.calls[0][0].data.totpPendingEnc as string;
    expect(stored).not.toContain(started.secret);
    expect(openTotpSecret(stored)).toBe(started.secret);
  });

  it('confirms a code, stores hashes, and returns the recovery codes once', async () => {
    const pending = sealTotpSecret(SECRET);
    db.user.findUnique.mockResolvedValueOnce(null);
    expect(await account.confirmTotpSetup('u1', CODE, NOW)).toEqual({ error: 'unauthorized' });
    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpPendingEnc: pending,
    });
    expect(await account.confirmTotpSetup('u1', CODE, NOW)).toEqual({ error: 'already_enabled' });
    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null, totpPendingEnc: null });
    expect(await account.confirmTotpSetup('u1', CODE, NOW)).toEqual({ error: 'not_pending' });
    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null, totpPendingEnc: 'garbage' });
    expect(await account.confirmTotpSetup('u1', CODE, NOW)).toEqual({ error: 'invalid_code' });
    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null, totpPendingEnc: pending });
    expect(await account.confirmTotpSetup('u1', '000000', NOW)).toEqual({ error: 'invalid_code' });

    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null, totpPendingEnc: pending });
    const ok = await account.confirmTotpSetup('u1', ` ${CODE} `, NOW);
    if ('error' in ok) throw new Error(ok.error);
    expect(ok.recoveryCodes).toHaveLength(10);
    const written = db.totpRecoveryCode.createMany.mock.calls[0][0].data as {
      codeHash: string;
    }[];
    expect(written).toHaveLength(10);
    written.forEach((row, i) => {
      expect(row.codeHash).toBe(hashGeneratedRecoveryCode(ok.recoveryCodes[i]));
      expect(JSON.stringify(row)).not.toContain(ok.recoveryCodes[i]);
    });
    expect(db.user.updateMany.mock.calls[0][0].data.totpSecretEnc).toBe(pending);
    expect(db.user.updateMany.mock.calls[0][0].data.totpPendingEnc).toBeNull();

    db.user.findUnique.mockResolvedValueOnce({ totpEnabledAt: null, totpPendingEnc: pending });
    db.user.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await account.confirmTotpSetup('u1', CODE, NOW)).toEqual({ error: 'not_pending' });
    expect(db.totpRecoveryCode.createMany).toHaveBeenCalledTimes(1);
  });

  it('accepts a TOTP or a single-use recovery code, and turns 2FA off', async () => {
    const enc = sealTotpSecret(SECRET);
    const hash = hashGeneratedRecoveryCode('ABCDE-FGHJK');
    db.user.findUnique.mockResolvedValueOnce(null);
    expect(await account.consumeTotpFactor('u1', CODE, NOW)).toBeNull();
    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: null,
      totpSecretEnc: enc,
      totpRecoveryCodes: [],
    });
    expect(await account.consumeTotpFactor('u1', CODE, NOW)).toBeNull();
    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: null,
      totpRecoveryCodes: [],
    });
    expect(await account.consumeTotpFactor('u1', CODE, NOW)).toBeNull();

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: enc,
      totpRecoveryCodes: [],
    });
    expect(await account.consumeTotpFactor('u1', CODE, NOW)).toBe('totp');
    expect(db.totpRecoveryCode.updateMany).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: 'garbage',
      totpRecoveryCodes: [
        { id: 'no', codeHash: hashGeneratedRecoveryCode('ZZZZZ-ZZZZZ') },
        { id: 'yes', codeHash: hash },
      ],
    });
    expect(await account.consumeTotpFactor('u1', 'abcde-fghjk', NOW)).toBe('recovery');
    expect(db.totpRecoveryCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'yes', usedAt: null },
      data: { usedAt: new Date(NOW) },
    });

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: enc,
      totpRecoveryCodes: [{ id: 'no', codeHash: hash }],
    });
    expect(await account.consumeTotpFactor('u1', '000000', NOW)).toBeNull();

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: enc,
      totpRecoveryCodes: [{ id: 'yes', codeHash: hash }],
    });
    db.totpRecoveryCode.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await account.consumeTotpFactor('u1', 'ABCDE-FGHJK', NOW)).toBeNull();

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: enc,
      totpRecoveryCodes: [],
    });
    expect(await account.disableTotp('u1', '000000', NOW)).toEqual({ error: 'invalid_code' });

    db.user.findUnique.mockResolvedValueOnce({
      totpEnabledAt: new Date(NOW),
      totpSecretEnc: enc,
      totpRecoveryCodes: [],
    });
    expect(await account.disableTotp('u1', CODE, NOW)).toEqual({ ok: true });
    expect(db.user.update.mock.calls.at(-1)[0].data).toEqual({
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpPendingEnc: null,
    });
    expect(db.totpRecoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('does not log a secret or a code', () => {
    const src = readFileSync(path.join(__dirname, 'totp-account.ts'), 'utf8');
    expect(src).not.toMatch(/console\./);
  });
});
