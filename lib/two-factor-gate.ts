/**
 * P2-08: when the active organization requires two-factor authentication and this
 * user has not turned it on, the app pages send them to Settings to set it up.
 * API keys are not affected; this is only the dashboard guidance.
 */
import prisma from '@/lib/prisma';

export const TOTP_SETUP_PATH = '/settings#two-factor';

/** Path to the setup screen, or null when the user may continue. */
export async function twoFactorGatePath(
  userId: string,
  organizationId: string | null | undefined,
): Promise<string | null> {
  if (!organizationId) return null;
  const [user, org] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } }),
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { requireTwoFactor: true },
    }),
  ]);
  if (org?.requireTwoFactor && !user?.totpEnabledAt) return TOTP_SETUP_PATH;
  return null;
}
