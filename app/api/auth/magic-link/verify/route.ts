import { NextResponse } from 'next/server';
import { verifyMagicLinkToken } from '@/lib/magic-link';
import { checkMagicLinkVerifyRateLimit } from '@/lib/auth-rate-limit';
import { clientIp } from '@/lib/rate-limit';
import { writeAuditLog } from '@/lib/audit-log';
import { safeReturnTo } from '@/lib/safe-return-to';
import { startLoginSession, startTotpChallenge } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(body: unknown, status = 200, extra?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { 'cache-control': 'no-store', ...extra },
  });
}

/**
 * POST { token, returnTo? } — AUTH-01 scanner-safe magic-link verify.
 * Tokens are only ever consumed on POST, never on GET.
 */
export async function POST(req: Request) {
  const limit = await checkMagicLinkVerifyRateLimit(req);
  if (!limit.ok) {
    return json({ error: 'rate_limited' }, 429, { 'Retry-After': String(limit.retryAfterSec) });
  }

  const body = (await req.json().catch(() => null)) as {
    token?: unknown;
    returnTo?: unknown;
  } | null;
  const token = body && typeof body.token === 'string' ? body.token : '';
  const ip = clientIp(req);
  const userAgent = req.headers.get('user-agent');
  const returnTo = safeReturnTo(body?.returnTo);

  const result = await verifyMagicLinkToken({ token, ip, userAgent });
  if (!result.ok) {
    return json({ error: result.error }, 401);
  }

  if (result.totpRequired) {
    // 2FA-aware: magic link must not bypass TOTP.
    await startTotpChallenge({
      userId: result.user.id,
      email: result.user.email,
      name: result.user.name || undefined,
      image: result.user.image || undefined,
      organizationId: result.organizationId,
      returnTo,
      provider: 'magic_link',
    });
    return json({ ok: true, totpRequired: true });
  }

  await startLoginSession({
    userId: result.user.id,
    email: result.user.email,
    name: result.user.name || undefined,
    image: result.user.image || undefined,
    organizationId: result.organizationId,
  });

  await writeAuditLog({
    action: 'auth.magic_link.success',
    actorUserId: result.user.id,
    actorEmail: result.user.email,
    targetUserId: result.user.id,
    targetEmail: result.user.email,
    ip,
    userAgent,
    meta: { via: 'direct' },
  });

  return json({
    ok: true,
    returnTo: result.twoFactorSetupPath || returnTo,
  });
}
