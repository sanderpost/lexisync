/**
 * P2-09: turn a validated OIDC identity into a user.
 *
 * An issuer+subject that is already linked signs in as that user.
 * A verified email is linked to an existing account with that address.
 * An unverified email is never attached to an account, new or existing.
 * A verified domain in OIDC_DOMAIN_MAP joins that organization with the
 * configured role (never owner or admin). Tokens are not stored.
 */
import { createOrganization } from '@/lib/auth';
import { emailDomain, parseOidcDomainMap } from '@/lib/oidc/domain-map';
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

/**
 * When the email is verified and its domain is mapped, return that organization.
 * An existing membership is left as it is (the role is not raised or lowered).
 * A missing organization does not fail the login.
 */
async function mappedOrganization(
  userId: string,
  email: string,
  emailVerified: boolean,
): Promise<string | null> {
  if (!emailVerified) return null;
  const parsed = parseOidcDomainMap(process.env.OIDC_DOMAIN_MAP);
  if (!parsed.ok) throw new Error(parsed.error);
  const domain = emailDomain(email);
  const entry = domain ? parsed.entries.find((item) => item.domain === domain) : undefined;
  if (!entry) return null;
  const org = await prisma.organization.findUnique({
    where: { slug: entry.slug },
    select: { id: true },
  });
  if (!org) {
    console.error('[oidc] domain organization was not found');
    return null;
  }
  const existing = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId, organizationId: org.id } },
    select: { id: true },
  });
  if (!existing) {
    try {
      await prisma.membership.create({
        data: { userId, organizationId: org.id, role: entry.role },
      });
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== 'P2002') throw e;
    }
  }
  return org.id;
}

async function organizationFor(
  userId: string,
  email: string,
  name: string | null | undefined,
  emailVerified: boolean,
) {
  const mapped = await mappedOrganization(userId, email, emailVerified);
  if (mapped) return mapped;
  return ensurePersonalOrg(userId, email, name);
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
    const verifiedEmail = profile.emailVerified ? (profile.email || '').trim().toLowerCase() : '';
    const organizationId = await organizationFor(
      linked.user.id,
      verifiedEmail.includes('@') ? verifiedEmail : linked.user.email,
      profile.name || linked.user.name,
      verifiedEmail.includes('@'),
    );
    return { user: toUser(linked.user), organizationId };
  }

  const email = (profile.email || '').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('oidc_email_missing');
  // Unverified emails are never attached to an account, new or existing.
  if (!profile.emailVerified) throw new Error('email_not_verified');

  const byEmail = await prisma.user.findUnique({ where: { email }, select: USER_SELECT });
  if (byEmail?.disabledAt) throw new Error('account_disabled');
  if (byEmail) {
    try {
      await prisma.oidcIdentity.create({
        data: { userId: byEmail.id, issuer: profile.issuer, subject: profile.sub },
      });
    } catch (e) {
      if ((e as { code?: string } | null)?.code === 'P2002') throw new Error('oidc_failed');
      throw e;
    }
    const promote = isPlatformAdminEmail(byEmail.email);
    if (!byEmail.totpEnabledAt || profile.name || (promote && !byEmail.isPlatformAdmin)) {
      await prisma.user.update({
        where: { id: byEmail.id },
        data: {
          lastLoginAt: byEmail.totpEnabledAt ? undefined : new Date(),
          name: profile.name || undefined,
          isPlatformAdmin: promote ? true : undefined,
        },
      });
    }
    const organizationId = await organizationFor(
      byEmail.id,
      email,
      profile.name || byEmail.name,
      true,
    );
    return { user: toUser(byEmail), organizationId };
  }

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

  const organizationId = await organizationFor(created.id, created.email, created.name, true);
  return { user: created, organizationId };
}
