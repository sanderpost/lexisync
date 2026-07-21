import prisma from '@/lib/prisma';
import {
  isPlatformAdminEmail,
  platformAdminGithubIds,
} from '@/lib/platform-admin';

/** Resolve platform-admin flag; auto-promotes bootstrap emails / github ids. */
export async function resolveIsPlatformAdmin(userId: string | undefined | null): Promise<boolean> {
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      isPlatformAdmin: true,
      disabledAt: true,
      accounts: { select: { provider: true, providerAccountId: true } },
    },
  });
  if (!user || user.disabledAt) return false;
  if (user.isPlatformAdmin) return true;

  const githubMatch = user.accounts.some(
    (a) => a.provider === 'github' && platformAdminGithubIds().includes(a.providerAccountId)
  );
  if (isPlatformAdminEmail(user.email) || githubMatch) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        isPlatformAdmin: true,
        ...(githubMatch && user.email.endsWith('@users.noreply.github.com')
          ? { email: 'sander.post@outlook.com' }
          : {}),
      },
    });
    return true;
  }
  return false;
}
