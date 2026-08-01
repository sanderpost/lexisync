import prisma from '@/lib/prisma';
import { isPlatformAdminEmail } from '@/lib/platform-admin';

/**
 * Resolve platform-admin flag; auto-promotes bootstrap admins by email
 * so the first eligible login works without manual configuration.
 */
export async function resolveIsPlatformAdmin(userId: string | undefined | null): Promise<boolean> {
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, isPlatformAdmin: true, disabledAt: true },
  });
  if (!user || user.disabledAt) return false;
  if (user.isPlatformAdmin) return true;
  if (isPlatformAdminEmail(user.email)) {
    await prisma.user.update({
      where: { id: userId },
      data: { isPlatformAdmin: true },
    });
    return true;
  }
  return false;
}
