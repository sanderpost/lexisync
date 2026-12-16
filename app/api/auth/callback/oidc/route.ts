import { NextResponse } from 'next/server';
import { recordLoginEvent } from '@/lib/audit-log';
import { completeOidcLogin } from '@/lib/oidc/account';
import { exchangeOidcCode } from '@/lib/oidc/client';
import { readOidcConfig } from '@/lib/oidc/config';
import { loadDiscovery } from '@/lib/oidc/discovery';
import { verifyOidcIdToken } from '@/lib/oidc/jwt';
import { safeEqual } from '@/lib/oidc/pkce';
import prisma from '@/lib/prisma';
import { clientIp } from '@/lib/rate-limit';
import { safeReturnTo } from '@/lib/safe-return-to';
import { getSession, startLoginSession, startTotpChallenge } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const USER_ERRORS = new Set([
  'email_not_verified',
  'oidc_email_missing',
  'oidc_email_in_use',
  'account_disabled',
  'oidc_domain_role',
  'oidc_misconfigured',
]);

function redirectError(req: Request, code: string) {
  const url = new URL('/login', req.url);
  url.searchParams.set('error', code);
  return NextResponse.redirect(url);
}

/**
 * OIDC callback — GET /api/auth/callback/oidc?code=&state=
 * Validates state, exchanges the code with PKCE, and checks the id_token
 * (issuer, audience, exp, nonce, signature). A user with TOTP stays logged out
 * until the second factor. returnTo goes through safeReturnTo.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const session = await getSession();
  const ip = clientIp(req);
  const userAgent = req.headers.get('user-agent');

  const stateOk =
    Boolean(state) &&
    session.oauthProvider === 'oidc' &&
    typeof session.oauthState === 'string' &&
    typeof session.oidcNonce === 'string' &&
    typeof session.oidcCodeVerifier === 'string' &&
    safeEqual(session.oauthState, state || '');

  if (url.searchParams.get('error') || !stateOk || !code) {
    const reason = !code || !state ? 'missing_code' : 'invalid_state';
    if (stateOk) {
      session.oauthState = undefined;
      session.oauthProvider = undefined;
      session.oauthReturnTo = undefined;
      session.oidcNonce = undefined;
      session.oidcCodeVerifier = undefined;
      await session.save();
    }
    return redirectError(req, url.searchParams.get('error') && stateOk ? 'oidc_failed' : reason);
  }

  const returnTo = safeReturnTo(session.oauthReturnTo);
  const nonce = session.oidcNonce as string;
  const verifier = session.oidcCodeVerifier as string;
  session.oauthState = undefined;
  session.oauthProvider = undefined;
  session.oauthReturnTo = undefined;
  session.oidcNonce = undefined;
  session.oidcCodeVerifier = undefined;
  await session.save();

  const cfg = readOidcConfig();
  if (!cfg.ok) return redirectError(req, cfg.error);

  try {
    const { doc, jwks } = await loadDiscovery(cfg.config.issuer);
    const { idToken } = await exchangeOidcCode({
      tokenEndpoint: doc.tokenEndpoint,
      clientId: cfg.config.clientId,
      clientSecret: cfg.config.clientSecret,
      code,
      redirectUri: cfg.config.redirectUri,
      codeVerifier: verifier,
    });
    const claims = verifyOidcIdToken(idToken, {
      jwks,
      issuer: doc.tokenIssuer,
      audience: cfg.config.clientId,
      nonce,
    });
    const { user, organizationId } = await completeOidcLogin({
      issuer: cfg.config.issuer,
      sub: claims.sub,
      email: claims.email,
      emailVerified: claims.emailVerified,
      name: claims.name,
    });

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { onboardingComplete: true, onboardingStep: true },
    });
    let dest = returnTo;
    if (org && !org.onboardingComplete) {
      dest = `/onboarding/${org.onboardingStep || 1}`;
    }

    const identity = {
      userId: user.id,
      email: user.email,
      name: user.name || claims.name || undefined,
      image: user.image || undefined,
      organizationId,
    };
    if (user.totpEnabledAt) {
      await startTotpChallenge({ ...identity, returnTo: dest, provider: 'oidc' });
      return NextResponse.redirect(new URL('/login/two-factor', req.url));
    }

    await startLoginSession(identity);
    await recordLoginEvent({
      userId: user.id,
      email: user.email,
      provider: 'oidc',
      ip,
      userAgent,
      success: true,
    });
    return NextResponse.redirect(new URL(dest, req.url));
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    const code = USER_ERRORS.has(msg) ? msg : 'oidc_failed';
    console.error('[oidc] callback failed', code);
    await recordLoginEvent({
      provider: 'oidc',
      ip,
      userAgent,
      success: false,
    });
    return redirectError(req, code);
  }
}
