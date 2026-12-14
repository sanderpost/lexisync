import { NextResponse } from 'next/server';
import { appBaseUrl, requestPasswordReset } from '@/lib/password-reset';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Same body for every outcome: no user enumeration. */
const SAME = {
  ok: true,
  message: 'Als dit e-mailadres bij een account hoort, is er een resetlink verstuurd.',
};

/** POST { email } — "Wachtwoord vergeten" (P1-06). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  try {
    await requestPasswordReset({
      email: body?.email,
      ip: clientIp(req),
      baseUrl: appBaseUrl(req),
      userAgent: req.headers.get('user-agent'),
    });
  } catch (e) {
    console.error('[password-reset] request failed', e instanceof Error ? e.message : e);
  }
  return NextResponse.json(SAME);
}
