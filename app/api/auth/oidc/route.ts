import { NextResponse } from 'next/server';
import { authorizeUrlFor } from '@/lib/oidc/client';
import { readOidcConfig } from '@/lib/oidc/config';
import { loadDiscovery } from '@/lib/oidc/discovery';
import { pkceChallenge, randomUrlToken } from '@/lib/oidc/pkce';
import { safeReturnTo } from '@/lib/safe-return-to';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Start OIDC — GET /api/auth/oidc?returnTo=
 * Authorization code with PKCE (S256), state and nonce. The verifier stays in the session.
 */
export async function GET(req: Request) {
  const cfg = readOidcConfig();
  if (!cfg.ok) {
    return NextResponse.redirect(new URL(`/login?error=${cfg.error}`, req.url));
  }

  let loaded: Awaited<ReturnType<typeof loadDiscovery>>;
  try {
    loaded = await loadDiscovery(cfg.config.issuer);
  } catch {
    console.error('[oidc] discovery failed');
    return NextResponse.redirect(new URL('/login?error=oidc_failed', req.url));
  }

  const state = randomUrlToken();
  const nonce = randomUrlToken();
  const verifier = randomUrlToken();
  const url = authorizeUrlFor(cfg.config, loaded.doc, {
    state,
    nonce,
    codeChallenge: pkceChallenge(verifier),
  });

  const returnTo = safeReturnTo(new URL(req.url).searchParams.get('returnTo'));
  const session = await getSession();
  session.oauthState = state;
  session.oauthProvider = 'oidc';
  session.oauthReturnTo = returnTo;
  session.oidcNonce = nonce;
  session.oidcCodeVerifier = verifier;
  await session.save();

  return NextResponse.redirect(url);
}
