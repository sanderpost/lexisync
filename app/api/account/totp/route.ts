import { NextResponse } from 'next/server';
import { checkTotpRateLimit } from '@/lib/auth-rate-limit';
import { getSession } from '@/lib/session';
import { beginTotpSetup, confirmTotpSetup, disableTotp, totpStatus } from '@/lib/totp-account';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(body: unknown, status = 200, extra?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { 'cache-control': 'no-store', ...extra },
  });
}

/** GET /api/account/totp — whether this user has two-factor authentication on. No secret. */
export async function GET() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return json({ error: 'unauthorized' }, 401);
  return json(await totpStatus(session.userId));
}

/**
 * POST /api/account/totp
 * { action: 'setup' } starts enrollment (QR + secret, once).
 * { action: 'confirm', code } turns it on and returns 10 recovery codes, once.
 * { action: 'disable', code } turns it off. Code attempts are rate-limited.
 * The code and the secret are never written to the log.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return json({ error: 'unauthorized' }, 401);
  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    code?: unknown;
  } | null;
  if (!body || typeof body.action !== 'string') return json({ error: 'invalid' }, 400);

  if (body.action === 'setup') {
    const result = await beginTotpSetup(session.userId, session.email || 'user');
    if ('error' in result) return json(result, result.error === 'already_enabled' ? 409 : 401);
    return json(result);
  }
  if (body.action !== 'confirm' && body.action !== 'disable')
    return json({ error: 'invalid' }, 400);

  const code = typeof body.code === 'string' ? body.code : '';
  if (!code.trim()) return json({ error: 'invalid_code' }, 400);
  const limit = await checkTotpRateLimit(req, session.userId);
  if (!limit.ok) {
    return json({ error: 'rate_limited' }, 429, { 'retry-after': String(limit.retryAfterSec) });
  }
  const result =
    body.action === 'confirm'
      ? await confirmTotpSetup(session.userId, code)
      : await disableTotp(session.userId, code);
  if ('error' in result) return json(result, 400);
  return json(result);
}
