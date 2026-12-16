/**
 * P2-09: turn a validated OIDC identity into a user.
 *
 * An issuer+subject that is already linked signs in as that user.
 * A new verified email creates a user. Linking to an account that already
 * exists for that email is refused here (the linking rules are a follow-up):
 * an unverified email is never attached to an existing account.
 * Tokens are not stored.
 */
import { createOrganization } from '@/lib/auth';
import { isPlatformAdminEmail } from '@/lib/platform-admin';
import prisma from '@/lib/prisma';

export type OidcProfile = {
  issuer: string;
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
};

export type OidcLoginUser = {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  totpEnabledAt: Date | null;
};

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  image: true,
  totpEnabledAt: true,
  disabledAt: true,
  isPlatformAdmin: true,
} as const;

async function ensurePersonalOrg(userId: string, email: string, name?: string | null) {
  const existing = await prisma.membership.findFirst({
    where: { userId },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing.organizationId;
  const orgName =
    (name && `${name.split(' ')[0]}'s workspace`) || `${email.split('@')[0]} workspace`;
  const org = await createOrganization(orgName);
  await prisma.membership.create({
    data: { userId, organizationId: org.id, role: 'owner' },
  });
  return org.id;
}

function toUser(row: {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  totpEnabledAt: Date | null;
}): OidcLoginUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    image: row.image,
    totpEnabledAt: row.totpEnabledAt,
  };
}

export async function completeOidcLogin(profile: OidcProfile): Promise<{
  user: OidcLoginUser;
  organizationId: string;
}> {
  if (!profile.issuer || !profile.sub) throw new Error('oidc_failed');

  const linked = await prisma.oidcIdentity.findUnique({
    where: { issuer_subject: { issuer: profile.issuer, subject: profile.sub } },
    include: {
      user: { select: USER_SELECT },
    },
  });

  if (linked) {
    if (linked.user.disabledAt) throw new Error('account_disabled');
    const promote = isPlatformAdminEmail(linked.user.email);
    if (!linked.user.totpEnabledAt || profile.name || (promote && !linked.user.isPlatformAdmin)) {
      await prisma.user.update({
        where: { id: linked.user.id },
        data: {
          lastLoginAt: linked.user.totpEnabledAt ? undefined : new Date(),
          name: profile.name || undefined,
          isPlatformAdmin: promote ? true : undefined,
        },
      });
    }
    const organizationId = await ensurePersonalOrg(
      linked.user.id,
      linked.user.email,
      profile.name || linked.user.name,
    );
    return { user: toUser(linked.user), organizationId };
  }

  const email = (profile.email || '').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('oidc_email_missing');
  // Unverified emails are never attached to an account, new or existing.
  if (!profile.emailVerified) throw new Error('email_not_verified');

  const byEmail = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (byEmail) throw new Error('oidc_email_in_use');

  let created: OidcLoginUser;
  try {
    created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: profile.name || email.split('@')[0],
          emailVerified: new Date(),
          isPlatformAdmin: isPlatformAdminEmail(email),
          lastLoginAt: new Date(),
        },
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          totpEnabledAt: true,
        },
      });
      await tx.oidcIdentity.create({
        data: { userId: user.id, issuer: profile.issuer, subject: profile.sub },
      });
      return user;
    });
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'P2002') throw new Error('oidc_email_in_use');
    throw e;
  }

  const organizationId = await ensurePersonalOrg(created.id, created.email, created.name);
  return { user: created, organizationId };
}
