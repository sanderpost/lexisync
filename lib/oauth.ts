import { createHash, randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { createOrganization } from '@/lib/auth';
import { isPlatformAdminEmail } from '@/lib/platform-admin';

export type OAuthProvider = 'google' | 'github' | 'microsoft';

export type ProviderProfile = {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  name?: string | null;
  image?: string | null;
  emailVerified?: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  idToken?: string;
  scope?: string;
  tokenType?: string;
};

function appUrl() {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    'http://localhost:3000';
  return raw.replace(/\/$/, '');
}

export function callbackUrl(provider: OAuthProvider) {
  return `${appUrl()}/api/auth/callback/${provider}`;
}

export function getProviderConfig(provider: OAuthProvider) {
  if (provider === 'google') {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) return null;
    return {
      clientId,
      clientSecret,
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
      scopes: ['openid', 'email', 'profile'],
    };
  }
  if (provider === 'github') {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) return null;
    return {
      clientId,
      clientSecret,
      authUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      userInfoUrl: 'https://api.github.com/user',
      scopes: ['read:user', 'user:email'],
    };
  }
  // microsoft
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim();
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim();
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || 'common';
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    authUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    userInfoUrl: 'https://graph.microsoft.com/v1.0/me',
    scopes: ['openid', 'email', 'profile', 'User.Read', 'offline_access'],
  };
}

export function listConfiguredProviders(): OAuthProvider[] {
  const all: OAuthProvider[] = ['google', 'github', 'microsoft'];
  return all.filter((p) => getProviderConfig(p) !== null);
}

export function createOAuthState(): string {
  return randomBytes(24).toString('hex');
}

export function buildAuthorizeUrl(provider: OAuthProvider, state: string): string | null {
  const cfg = getProviderConfig(provider);
  if (!cfg) return null;
  const url = new URL(cfg.authUrl);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', callbackUrl(provider));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', cfg.scopes.join(' '));
  url.searchParams.set('state', state);
  if (provider === 'google') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
  }
  if (provider === 'microsoft') {
    url.searchParams.set('response_mode', 'query');
  }
  return url.toString();
}

async function exchangeCode(provider: OAuthProvider, code: string) {
  const cfg = getProviderConfig(provider);
  if (!cfg) throw new Error(`Provider ${provider} is not configured`);

  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code,
    redirect_uri: callbackUrl(provider),
    grant_type: 'authorization_code',
  });

  const res = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      `Token exchange failed (${res.status}): ${JSON.stringify(data).slice(0, 300)}`
    );
  }
  return data as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
    id_token?: string;
  };
}

async function fetchGithubEmail(accessToken: string): Promise<string | null> {
  const res = await fetch('https://api.github.com/user/emails', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'LexiSync',
    },
  });
  if (!res.ok) return null;
  const emails = (await res.json()) as Array<{
    email: string;
    primary?: boolean;
    verified?: boolean;
  }>;
  const real = emails.filter(
    (e) => e.verified && e.email && !e.email.endsWith('@users.noreply.github.com')
  );
  const primaryReal = real.find((e) => e.primary);
  if (primaryReal) return primaryReal.email;
  if (real[0]) return real[0].email;
  const primary = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified);
  return primary?.email || emails[0]?.email || null;
}

export async function fetchProviderProfile(
  provider: OAuthProvider,
  code: string
): Promise<ProviderProfile> {
  const tokens = await exchangeCode(provider, code);
  const accessToken = tokens.access_token;
  const cfg = getProviderConfig(provider)!;

  if (provider === 'google') {
    const res = await fetch(cfg.userInfoUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const u = (await res.json()) as {
      sub: string;
      email?: string;
      name?: string;
      picture?: string;
      email_verified?: boolean;
    };
    if (!res.ok || !u.email) throw new Error('Failed to load Google profile');
    return {
      provider,
      providerAccountId: u.sub,
      email: u.email.toLowerCase(),
      name: u.name,
      image: u.picture,
      emailVerified: Boolean(u.email_verified),
      accessToken,
      refreshToken: tokens.refresh_token,
      expiresAt: tokens.expires_in ? Math.floor(Date.now() / 1000) + tokens.expires_in : undefined,
      idToken: tokens.id_token,
      scope: tokens.scope,
      tokenType: tokens.token_type,
    };
  }

  if (provider === 'github') {
    const res = await fetch(cfg.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'LexiSync',
      },
    });
    const u = (await res.json()) as {
      id: number;
      login: string;
      name?: string;
      avatar_url?: string;
      email?: string | null;
    };
    if (!res.ok) throw new Error('Failed to load GitHub profile');
    // Always prefer emails API so we get verified real emails (e.g. outlook.com)
    let email = (await fetchGithubEmail(accessToken))?.toLowerCase() || null;
    if (!email && u.email) email = u.email.toLowerCase();
    if (!email) {
      email = `github-${u.id}@users.noreply.github.com`;
    }
    return {
      provider,
      providerAccountId: String(u.id),
      email,
      name: u.name || u.login,
      image: u.avatar_url,
      emailVerified: !email.endsWith('@users.noreply.github.com'),
      accessToken,
      scope: tokens.scope,
      tokenType: tokens.token_type,
    };
  }

  // microsoft
  const res = await fetch(cfg.userInfoUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const u = (await res.json()) as {
    id: string;
    displayName?: string;
    mail?: string;
    userPrincipalName?: string;
  };
  if (!res.ok) throw new Error('Failed to load Microsoft profile');
  const email = (u.mail || u.userPrincipalName || '').toLowerCase();
  if (!email) throw new Error('Microsoft account has no email');
  return {
    provider,
    providerAccountId: u.id,
    email,
    name: u.displayName,
    image: null,
    emailVerified: true,
    accessToken,
    refreshToken: tokens.refresh_token,
    expiresAt: tokens.expires_in ? Math.floor(Date.now() / 1000) + tokens.expires_in : undefined,
    idToken: tokens.id_token,
    scope: tokens.scope,
    tokenType: tokens.token_type,
  };
}

/**
 * Upsert user + OAuth account. Ensures the user has at least one org membership.
 * Returns user + preferred organization id.
 */
export async function upsertUserFromOAuth(profile: ProviderProfile) {
  const adminPromote = isPlatformAdminEmail(profile.email);

  const existingAccount = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: profile.provider,
        providerAccountId: profile.providerAccountId,
      },
    },
    include: {
      user: {
        include: {
          memberships: { orderBy: { createdAt: 'asc' }, take: 1 },
        },
      },
    },
  });

  if (existingAccount) {
    if (existingAccount.user.disabledAt) {
      throw new Error('account_disabled');
    }
    await prisma.account.update({
      where: { id: existingAccount.id },
      data: {
        accessToken: profile.accessToken,
        refreshToken: profile.refreshToken,
        expiresAt: profile.expiresAt,
        idToken: profile.idToken,
        scope: profile.scope,
        tokenType: profile.tokenType,
      },
    });
    const user = await prisma.user.update({
      where: { id: existingAccount.userId },
      data: {
        // Prefer real email over github noreply once available
        email:
          profile.email &&
          !profile.email.endsWith('@users.noreply.github.com') &&
          existingAccount.user.email.endsWith('@users.noreply.github.com')
            ? profile.email
            : undefined,
        name: profile.name || undefined,
        image: profile.image || undefined,
        emailVerified: profile.emailVerified ? new Date() : undefined,
        lastLoginAt: new Date(),
        isPlatformAdmin: adminPromote ? true : undefined,
      },
      include: {
        memberships: { orderBy: { createdAt: 'asc' }, take: 1 },
      },
    });

    let organizationId = user.memberships[0]?.organizationId;
    if (!organizationId) {
      organizationId = await ensurePersonalOrg(user.id, profile);
    }
    return { user, organizationId };
  }

  // Link by email if user already signed up with another provider
  let user = await prisma.user.findUnique({
    where: { email: profile.email },
    include: { memberships: { orderBy: { createdAt: 'asc' }, take: 1 } },
  });

  if (user?.disabledAt) {
    throw new Error('account_disabled');
  }

  if (!user) {
    user = await prisma.user.create({
      data: {
        email: profile.email,
        name: profile.name || profile.email.split('@')[0],
        image: profile.image || undefined,
        emailVerified: profile.emailVerified ? new Date() : undefined,
        lastLoginAt: new Date(),
        isPlatformAdmin: adminPromote,
      },
      include: { memberships: true },
    });
  } else {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        name: profile.name || undefined,
        image: profile.image || undefined,
        lastLoginAt: new Date(),
        isPlatformAdmin: adminPromote ? true : undefined,
      },
      include: { memberships: { orderBy: { createdAt: 'asc' }, take: 1 } },
    });
  }

  await prisma.account.create({
    data: {
      userId: user.id,
      provider: profile.provider,
      providerAccountId: profile.providerAccountId,
      accessToken: profile.accessToken,
      refreshToken: profile.refreshToken,
      expiresAt: profile.expiresAt,
      idToken: profile.idToken,
      scope: profile.scope,
      tokenType: profile.tokenType,
    },
  });

  let organizationId = user.memberships[0]?.organizationId;
  if (!organizationId) {
    organizationId = await ensurePersonalOrg(user.id, profile);
  }

  return { user, organizationId };
}

async function ensurePersonalOrg(userId: string, profile: ProviderProfile) {
  const orgName =
    (profile.name && `${profile.name.split(' ')[0]}'s workspace`) ||
    `${profile.email.split('@')[0]} workspace`;
  const org = await createOrganization(orgName);
  await prisma.membership.create({
    data: {
      userId,
      organizationId: org.id,
      role: 'owner',
    },
  });
  return org.id;
}

/** Soft fingerprint for audit logs (no PII). */
export function hashEmail(email: string) {
  return createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 12);
}
