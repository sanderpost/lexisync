import { NextResponse } from 'next/server';
import { appBaseUrl } from '@/lib/password-reset';
import { requestMagicLink } from '@/lib/magic-link';
import { clientIp } from '@/lib/rate-limit';
import { checkMagicLinkRequestRateLimit } from '@/lib/auth-rate-limit';
import { safeReturnTo } from '@/lib/safe-return-to';
import { authText, resolveAuthLang, storedLangCookie } from '@/lib/auth-i18n';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { email, returnTo? } — AUTH-01 magic-link request (uniform response, no enumeration). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown; returnTo?: unknown };
  const limit = await checkMagicLinkRequestRateLimit(req, body?.email);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      {
        status: 429,
        headers: {
          'cache-control': 'no-store',
          'Retry-After': String(limit.retryAfterSec),
        },
      },
    );
  }

  const cookieLocale = storedLangCookie(req);
  const acceptLanguage = req.headers.get('accept-language');
  try {
    await requestMagicLink({
      email: body?.email,
      baseUrl: appBaseUrl(req),
      returnTo: safeReturnTo(body?.returnTo),
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      cookieLocale,
      acceptLanguage,
    });
  } catch (e) {
    console.error('[magic-link] request failed', e instanceof Error ? e.message : e);
  }

  // Always return the exact same response regardless of whether the account exists.
  const lng = resolveAuthLang({ stored: cookieLocale, acceptLanguage });
  return NextResponse.json(
    { ok: true, message: authText(lng, 'magicLink.sent') },
    { headers: { 'cache-control': 'no-store' } },
  );
}
