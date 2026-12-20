import { NextResponse } from 'next/server';
import { listConfiguredProviders } from '@/lib/oauth';
import { getSession } from '@/lib/session';
import { isLocalAuthEnabled, isBootstrapOpen, isPublicSignupEnabled } from '@/lib/local-auth';
import { isPasswordLoginDisabled, isSelfHosted } from '@/lib/deploy-mode';
import { oidcLoginButton, readOidcConfig } from '@/lib/oidc/config';
import { isSmtpConfiguredAsync } from '@/lib/smtp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const providers = listConfiguredProviders();
  const localAuth = isLocalAuthEnabled();
  const oidcCfg = readOidcConfig();
  let bootstrap = false;
  if (localAuth) {
    try {
      bootstrap = await isBootstrapOpen();
    } catch {
      bootstrap = false;
    }
  }

  let loggedIn = false;
  let user: {
    id: string;
    email?: string;
    name?: string;
    image?: string;
    organizationId?: string;
  } | null = null;

  try {
    const session = await getSession();
    loggedIn = Boolean(session.isLoggedIn && session.userId);
    if (session.userId) {
      user = {
        id: session.userId,
        email: session.email,
        name: session.name,
        image: session.image,
        organizationId: session.organizationId,
      };
    }
  } catch (e) {
    console.error('[auth/providers] session read failed', e);
  }

  return NextResponse.json(
    {
      providers,
      loggedIn,
      user,
      localAuth: localAuth && (!isPasswordLoginDisabled() || bootstrap),
      passwordLoginDisabled: localAuth && isPasswordLoginDisabled(),
      breakGlass: localAuth && isPasswordLoginDisabled() && !bootstrap,
      oidc: oidcLoginButton(),
      oidcError: oidcCfg.ok || oidcCfg.error === 'oidc_not_configured' ? null : oidcCfg.error,
      bootstrap,
      publicSignup: isPublicSignupEnabled() && !isPasswordLoginDisabled(),
      selfHosted: isSelfHosted(),
      // P1-06 / AUTH-01: password reset and magic-link login require outbound mail.
      passwordResetByEmail: await isSmtpConfiguredAsync(),
      magicLinkEnabled: localAuth && (await isSmtpConfiguredAsync()),
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  );
}
