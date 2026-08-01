import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

/**
 * Bootstrap platform admin emails — public placeholders only.
 *
 * In production you should set `PLATFORM_ADMIN_EMAILS` via your secret store
 * (Vercel env, Docker `.env`, Kubernetes secret, …) rather than relying on
 * these defaults. The defaults exist so the very first login in a fresh
 * deployment works without configuration.
 */
const DEFAULT_ADMIN_EMAILS = ['admin@lexisync.example'];

/** Comma-separated list in PLATFORM_ADMIN_EMAILS, plus hardcoded bootstrap emails. */
export function platformAdminEmails(): string[] {
  const fromEnv = (process.env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...fromEnv]));
}

export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return platformAdminEmails().includes(email.trim().toLowerCase());
}

export async function requirePlatformAdmin() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      name: true,
      isPlatformAdmin: true,
      disabledAt: true,
      accounts: { select: { provider: true, providerAccountId: true } },
    },
  });
  if (!user || user.disabledAt) return null;

  // Bootstrap: promote users whose email is in the admin allowlist.
  if (!user.isPlatformAdmin && isPlatformAdminEmail(user.email)) {
    return prisma.user.update({
      where: { id: user.id },
      data: { isPlatformAdmin: true },
      select: {
        id: true,
        email: true,
        name: true,
        isPlatformAdmin: true,
        disabledAt: true,
      },
    });
  }

  if (!user.isPlatformAdmin) return null;
  return user;
}
