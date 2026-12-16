import prisma from '@/lib/prisma';
import { createOrganization } from '@/lib/auth';
import { hashPassword, validatePasswordStrength, verifyPassword } from '@/lib/password';
import {
  isLocalAuthEnabled,
  isPasswordLoginDisabled,
  isPublicSignupEnabled,
} from '@/lib/deploy-mode';
import { isPlatformAdminEmail } from '@/lib/platform-admin';

export { isLocalAuthEnabled, isPasswordLoginDisabled, isPublicSignupEnabled };

export async function countUsers(): Promise<number> {
  return prisma.user.count();
}

/** True when DB is empty — first local signup becomes platform admin. */
export async function isBootstrapOpen(): Promise<boolean> {
  if (!isLocalAuthEnabled()) return false;
  return (await countUsers()) === 0;
}

async function ensureOrgForUser(userId: string, email: string, name?: string | null) {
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

export type LocalUserResult = {
  user: {
    id: string;
    email: string;
    name: string | null;
    image: string | null;
    isPlatformAdmin: boolean;
  };
  organizationId: string;
  /** Password was correct and a TOTP or recovery code is still required. */
  totpRequired?: boolean;
};

export async function registerLocalUser(opts: {
  email: string;
  password: string;
  name?: string;
  /** Force platform admin (bootstrap or admin create) */
  makePlatformAdmin?: boolean;
  /** Set when platform admin creates the account (bypasses public signup gate). */
  fromAdmin?: boolean;
}): Promise<LocalUserResult> {
  if (!isLocalAuthEnabled()) throw new Error('local_auth_disabled');

  const email = opts.email.trim().toLowerCase();
  if (!email.includes('@') || email.length < 5) throw new Error('invalid_email');
  const pwErr = validatePasswordStrength(opts.password);
  if (pwErr) throw new Error('password_too_short');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error('email_taken');

  const userCount = await countUsers();
  const bootstrap = userCount === 0;
  // Password sign-in can be turned off. The empty database can still create the
  // first administrator, and a platform admin can still create accounts.
  if (isPasswordLoginDisabled() && !bootstrap && !opts.fromAdmin) {
    throw new Error('local_auth_disabled');
  }
  const makeAdmin = Boolean(opts.makePlatformAdmin) || bootstrap || isPlatformAdminEmail(email);

  // Gate: bootstrap always OK; public signup OK; admin path sets `fromAdmin`.
  if (!bootstrap && !opts.fromAdmin && !isPublicSignupEnabled()) {
    throw new Error('signup_closed');
  }

  const passwordHash = hashPassword(opts.password);
  const user = await prisma.user.create({
    data: {
      email,
      name: opts.name?.trim() || email.split('@')[0],
      passwordHash,
      emailVerified: new Date(),
      isPlatformAdmin: makeAdmin,
      lastLoginAt: new Date(),
    },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      isPlatformAdmin: true,
    },
  });

  const organizationId = await ensureOrgForUser(user.id, user.email, user.name);
  return { user, organizationId };
}

export async function loginLocalUser(opts: {
  email: string;
  password: string;
}): Promise<LocalUserResult> {
  if (!isLocalAuthEnabled()) throw new Error('local_auth_disabled');

  const email = opts.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      isPlatformAdmin: true,
      passwordHash: true,
      disabledAt: true,
      totpEnabledAt: true,
    },
  });
  if (isPasswordLoginDisabled()) {
    const breakGlass = Boolean(
      user && !user.disabledAt && (user.isPlatformAdmin || isPlatformAdminEmail(user.email)),
    );
    if (!breakGlass) {
      // Spend the same password check a normal login would, then refuse.
      // A correct password still does not sign a non-administrator in.
      if (user?.passwordHash) verifyPassword(opts.password, user.passwordHash);
      throw new Error('local_auth_disabled');
    }
  }

  if (!user || user.disabledAt) throw new Error('invalid_credentials');
  if (!user.passwordHash) throw new Error('oauth_only_account');
  if (!verifyPassword(opts.password, user.passwordHash)) {
    throw new Error('invalid_credentials');
  }

  const totpRequired = Boolean(user.totpEnabledAt);
  // The second factor has not succeeded yet, so this is not a completed login.
  if (!totpRequired) {
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
  }

  const organizationId = await ensureOrgForUser(user.id, user.email, user.name);
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
      isPlatformAdmin: user.isPlatformAdmin,
    },
    organizationId,
    totpRequired,
  };
}

export async function adminCreateLocalUser(opts: {
  email: string;
  password: string;
  name?: string;
  makePlatformAdmin?: boolean;
}): Promise<LocalUserResult> {
  if (!isLocalAuthEnabled()) throw new Error('local_auth_disabled');
  return registerLocalUser({
    email: opts.email,
    password: opts.password,
    name: opts.name,
    makePlatformAdmin: opts.makePlatformAdmin ?? false,
    fromAdmin: true,
  });
}
