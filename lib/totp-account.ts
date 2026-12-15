/**
 * P2-08: enroll, confirm and turn off TOTP for one user.
 *
 * The pending and active secrets are sealed (lib/totp). Recovery codes are
 * stored as hashes. This module does not log, and it never returns a secret
 * after setup or a recovery code after confirm.
 */
import prisma from '@/lib/prisma';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashGeneratedRecoveryCode,
  openTotpSecret,
  otpauthUri,
  recoveryCodeMatches,
  sealTotpSecret,
  totpQrSvg,
  verifyTotp,
} from '@/lib/totp';

export type TotpFailure = {
  error: 'unauthorized' | 'already_enabled' | 'not_pending' | 'invalid_code';
};

export async function totpStatus(userId: string): Promise<{ enabled: boolean }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpEnabledAt: true },
  });
  return { enabled: Boolean(user?.totpEnabledAt) };
}

/** Start setup. The plaintext secret is returned once, for the QR and manual entry. */
export async function beginTotpSetup(userId: string, email: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpEnabledAt: true },
  });
  if (!user) return { error: 'unauthorized' as const };
  if (user.totpEnabledAt) return { error: 'already_enabled' as const };
  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { totpPendingEnc: sealTotpSecret(secret) },
  });
  const otpauth = otpauthUri(email, secret);
  return { secret, otpauth, qrSvg: await totpQrSvg(otpauth) };
}

/**
 * Confirm the pending secret with a current code. The ten recovery codes are
 * returned once; only their hashes are stored.
 */
export async function confirmTotpSetup(
  userId: string,
  code: string,
  now = Date.now(),
): Promise<{ recoveryCodes: string[] } | TotpFailure> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpPendingEnc: true, totpEnabledAt: true },
  });
  if (!user) return { error: 'unauthorized' };
  if (user.totpEnabledAt) return { error: 'already_enabled' };
  if (!user.totpPendingEnc) return { error: 'not_pending' };
  const secret = openTotpSecret(user.totpPendingEnc);
  if (!secret || !verifyTotp(secret, code, now)) return { error: 'invalid_code' };
  const recoveryCodes = generateRecoveryCodes();
  const pending = user.totpPendingEnc;
  const saved = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: userId, totpEnabledAt: null, totpPendingEnc: pending },
      data: {
        totpSecretEnc: pending,
        totpPendingEnc: null,
        totpEnabledAt: new Date(now),
      },
    });
    if (updated.count !== 1) return false;
    await tx.totpRecoveryCode.deleteMany({ where: { userId } });
    await tx.totpRecoveryCode.createMany({
      data: recoveryCodes.map((plain) => ({ userId, codeHash: hashGeneratedRecoveryCode(plain) })),
    });
    return true;
  });
  if (!saved) return { error: 'not_pending' };
  return { recoveryCodes };
}

/**
 * Check a TOTP code or an unused recovery code for a user who already has 2FA.
 * A recovery code is marked used in the database. Returns null when it does not match.
 */
export async function consumeTotpFactor(
  userId: string,
  code: string,
  now = Date.now(),
): Promise<'totp' | 'recovery' | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      totpSecretEnc: true,
      totpEnabledAt: true,
      totpRecoveryCodes: { where: { usedAt: null }, select: { id: true, codeHash: true } },
    },
  });
  if (!user?.totpEnabledAt || !user.totpSecretEnc) return null;
  const secret = openTotpSecret(user.totpSecretEnc);
  if (secret && verifyTotp(secret, code, now)) return 'totp';
  let matchId: string | null = null;
  for (const row of user.totpRecoveryCodes) {
    if (recoveryCodeMatches(code, row.codeHash)) matchId = row.id;
  }
  if (!matchId) return null;
  const updated = await prisma.totpRecoveryCode.updateMany({
    where: { id: matchId, usedAt: null },
    data: { usedAt: new Date(now) },
  });
  return updated.count === 1 ? 'recovery' : null;
}

/** Turn 2FA off after a valid code. Clears the secret, the pending secret and every recovery code. */
export async function disableTotp(
  userId: string,
  code: string,
  now = Date.now(),
): Promise<{ ok: true } | TotpFailure> {
  const factor = await consumeTotpFactor(userId, code, now);
  if (!factor) return { error: 'invalid_code' };
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { totpSecretEnc: null, totpEnabledAt: null, totpPendingEnc: null },
    });
    await tx.totpRecoveryCode.deleteMany({ where: { userId } });
  });
  return { ok: true };
}
