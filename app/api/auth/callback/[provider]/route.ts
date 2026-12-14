import { NextResponse } from 'next/server';
import { fetchProviderProfile, upsertUserFromOAuth, type OAuthProvider } from '@/lib/oauth';
import { getSession, stampSessionIssued } from '@/lib/session';
import prisma from '@/lib/prisma';
import { recordLoginEvent } from '@/lib/audit-log';

export const runtime = 'nodejs';

const PROVIDERS = new Set(['google', 'github', 'microsoft']);

type Ctx = { params: Promise<{ provider: string }> };

function redirectError(req: Request, code: string, provider?: string) {
  const u = new URL('/login', req.url);
  u.searchParams.set('error', code);
  if (provider) u.searchParams.set('provider', provider);
  return NextResponse.redirect(u);
}

/**
 * OAuth callback — GET /api/auth/callback/[provider]?code=&state=
 */
export async function GET(req: Request, ctx: Ctx) {
  const { provider: raw } = await ctx.params;
  const provider = raw as OAuthProvider;
  if (!PROVIDERS.has(provider)) {
    return redirectError(req, 'unknown_provider');
  }

  const url = new URL(req.url);
  const err = url.searchParams.get('error');
  if (err) {
    return redirectError(req, err, provider);
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state) {
    return redirectError(req, 'missing_code', provider);
  }

  const session = await getSession();
  if (!session.oauthState || session.oauthState !== state) {
    return redirectError(req, 'invalid_state', provider);
  }
  if (session.oauthProvider && session.oauthProvider !== provider) {
    return redirectError(req, 'provider_mismatch', provider);
  }

  const returnTo = session.oauthReturnTo || '/dashboard';
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    null;
  const userAgent = req.headers.get('user-agent');

  try {
    const profile = await fetchProviderProfile(provider, code);
    const { user, organizationId } = await upsertUserFromOAuth(profile);

    session.oauthState = undefined;
    session.oauthProvider = undefined;
    session.oauthReturnTo = undefined;
    session.userId = user.id;
    session.email = user.email;
    session.name = user.name || profile.name || undefined;
    session.image = user.image || profile.image || undefined;
    session.organizationId = organizationId;
    session.isLoggedIn = true;
    stampSessionIssued(session);
    await session.save();

    await recordLoginEvent({
      userId: user.id,
      email: user.email,
      provider,
      ip,
      userAgent,
      success: true,
    });

    const org = await prisma.organization.findUnique({ where: { id: organizationId } });
    let dest = returnTo;
    if (org && !org.onboardingComplete) {
      dest = `/onboarding/${org.onboardingStep || 1}`;
    }

    return NextResponse.redirect(new URL(dest, req.url));
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    console.error('[oauth callback]', provider, e);
    await recordLoginEvent({
      provider,
      ip,
      userAgent,
      success: false,
    });
    if (msg === 'account_disabled') {
      return redirectError(req, 'account_disabled', provider);
    }
    return redirectError(req, 'oauth_failed', provider);
  }
}
