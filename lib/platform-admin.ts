import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

const DEFAULT_ADMIN_EMAILS = ['sander.post@outlook.com'];
/** Bootstrap GitHub account ids that should be platform admin (Sander). */
const DEFAULT_ADMIN_GITHUB_IDS = ['4763278'];

/** Comma-separated list in PLATFORM_ADMIN_EMAILS, plus hardcoded bootstrap emails. */
export function platformAdminEmails(): string[] {
  const fromEnv = (process.env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...fromEnv]));
}

export function platformAdminGithubIds(): string[] {
  const fromEnv = (process.env.PLATFORM_ADMIN_GITHUB_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_GITHUB_IDS, ...fromEnv]));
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

  const githubMatch = user.accounts.some(
    (a) => a.provider === 'github' && platformAdminGithubIds().includes(a.providerAccountId)
  );

  // Bootstrap: promote matching emails or github ids
  if (!user.isPlatformAdmin && (isPlatformAdminEmail(user.email) || githubMatch)) {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        isPlatformAdmin: true,
        // Prefer real email when we only have noreply
        email: isPlatformAdminEmail(user.email)
          ? undefined
          : user.email.endsWith('@users.noreply.github.com')
            ? 'sander.post@outlook.com'
            : undefined,
      },
      select: {
        id: true,
        email: true,
        name: true,
        isPlatformAdmin: true,
        disabledAt: true,
      },
    });
    return updated;
  }

  if (!user.isPlatformAdmin) return null;
  return user;
}

export async function recordLoginEvent(opts: {
  userId?: string | null;
  email?: string | null;
  provider?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  success?: boolean;
}) {
  try {
    await prisma.loginEvent.create({
      data: {
        userId: opts.userId || undefined,
        email: opts.email || undefined,
        provider: opts.provider || undefined,
        ip: opts.ip || undefined,
        userAgent: opts.userAgent?.slice(0, 500) || undefined,
        success: opts.success !== false,
      },
    });
  } catch (e) {
    console.error('[loginEvent]', e);
  }
}
