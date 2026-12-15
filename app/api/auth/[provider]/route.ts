import { safeReturnTo } from '@/lib/safe-return-to';
import { NextResponse } from 'next/server';
import { buildAuthorizeUrl, createOAuthState, type OAuthProvider } from '@/lib/oauth';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';

const PROVIDERS = new Set(['google', 'github', 'microsoft']);

type Ctx = { params: Promise<{ provider: string }> };

/**
 * Start OAuth — GET /api/auth/[provider]
 * Optional ?returnTo=/dashboard
 */
export async function GET(req: Request, ctx: Ctx) {
  const { provider: raw } = await ctx.params;
  const provider = raw as OAuthProvider;
  if (!PROVIDERS.has(provider)) {
    return NextResponse.json({ error: 'Unknown provider' }, { status: 404 });
  }

  const state = createOAuthState();
  const url = buildAuthorizeUrl(provider, state);
  if (!url) {
    return NextResponse.redirect(
      new URL(`/login?error=provider_not_configured&provider=${provider}`, req.url),
    );
  }

  const { searchParams } = new URL(req.url);
  const returnTo = safeReturnTo(searchParams.get('returnTo'));

  const session = await getSession();
  session.oauthState = state;
  session.oauthProvider = provider;
  session.oauthReturnTo = returnTo;
  await session.save();

  return NextResponse.redirect(url);
}
