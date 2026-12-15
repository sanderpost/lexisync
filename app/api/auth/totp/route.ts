import { NextResponse } from 'next/server';
import { checkTotpRateLimit } from '@/lib/auth-rate-limit';
import { recordLoginEvent } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';
import prisma from '@/lib/prisma';
import { readTotpChallenge, startLoginSession } from '@/lib/session';
import { consumeTotpFactor } from '@/lib/totp-account';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(body: unknown, status = 200, extra?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { 'cache-control': 'no-store', ...extra },
  });
}

/**
 * POST /api/auth/totp { code }
 * Second step after a password or OAuth login. A TOTP or recovery code
 * completes the session. The code is never logged. returnTo was stored with
 * safeReturnTo when the challenge started.
 */
export async function POST(req: Request) {
  const challenge = await readTotpChallenge();
  if (!challenge) return json({ error: 'totp_expired' }, 401);
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const code = body && typeof body.code === 'string' ? body.code : '';
  if (!code.trim()) return json({ error: 'invalid_code' }, 400);

  const limit = await checkTotpRateLimit(req, challenge.userId);
  if (!limit.ok) {
    return json({ error: 'rate_limited' }, 429, { 'retry-after': String(limit.retryAfterSec) });
  }

  const factor = await consumeTotpFactor(challenge.userId, code);
  const ip = clientIp(req);
  const userAgent = req.headers.get('user-agent');
  if (!factor) {
    await recordLoginEvent({
      userId: challenge.userId,
      email: challenge.email,
      provider: challenge.provider,
      ip,
      userAgent,
      success: false,
    });
    return json({ error: 'invalid_code' }, 401);
  }

  await prisma.user.update({
    where: { id: challenge.userId },
    data: { lastLoginAt: new Date() },
  });
  await startLoginSession({
    userId: challenge.userId,
    email: challenge.email,
    name: challenge.name,
    image: challenge.image,
    organizationId: challenge.organizationId,
  });
  await recordLoginEvent({
    userId: challenge.userId,
    email: challenge.email,
    provider: challenge.provider,
    ip,
    userAgent,
    success: true,
  });
  return json({ ok: true, returnTo: challenge.returnTo });
}
