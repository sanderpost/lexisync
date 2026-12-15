import { NextResponse } from 'next/server';
import { appBaseUrl, requestPasswordReset } from '@/lib/password-reset';
import { clientIp } from '@/lib/rate-limit';
import { authText, resolveAuthLang, storedLangCookie } from '@/lib/auth-i18n';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { email } — "Wachtwoord vergeten" (P1-06). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const cookieLocale = storedLangCookie(req);
  const acceptLanguage = req.headers.get('accept-language');
  // Response language: cookie, then Accept-Language, then English. It does not use
  // User.locale, so the response cannot reveal whether the email has an account.
  try {
    await requestPasswordReset({
      email: body?.email,
      ip: clientIp(req),
      baseUrl: appBaseUrl(req),
      userAgent: req.headers.get('user-agent'),
      cookieLocale,
      acceptLanguage,
    });
  } catch (e) {
    console.error('[password-reset] request failed', e instanceof Error ? e.message : e);
  }
  // Same body for every outcome: no user enumeration.
  const lng = resolveAuthLang({ stored: cookieLocale, acceptLanguage });
  return NextResponse.json({ ok: true, message: authText(lng, 'forgot.sent') });
}
