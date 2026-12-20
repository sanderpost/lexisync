import { NextResponse } from 'next/server';
import { loginLocalUser } from '@/lib/local-auth';
import { recordLoginEvent } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';
import { checkPasswordLoginRateLimit, recordPasswordLoginFailure } from '@/lib/auth-rate-limit';
import { safeReturnTo } from '@/lib/safe-return-to';
import { startLoginSession, startTotpChallenge } from '@/lib/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { email?: string; password?: string; returnTo?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const limit = await checkPasswordLoginRateLimit(req, body.email);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    );
  }
  try {
    const result = await loginLocalUser({
      email: body.email || '',
      password: body.password || '',
    });
    if (result.totpRequired) {
      // Password was correct. The session stays logged out until the second factor.
      await startTotpChallenge({
        userId: result.user.id,
        email: result.user.email,
        name: result.user.name || undefined,
        image: result.user.image || undefined,
        organizationId: result.organizationId,
        returnTo: safeReturnTo(body.returnTo),
        provider: 'local',
      });
      return NextResponse.json({ ok: true, totpRequired: true });
    }
    await startLoginSession({
      userId: result.user.id,
      email: result.user.email,
      name: result.user.name || undefined,
      image: result.user.image || undefined,
      organizationId: result.organizationId,
    });

    await recordLoginEvent({
      userId: result.user.id,
      email: result.user.email,
      provider: 'local',
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      success: true,
    });

    return NextResponse.json({
      ok: true,
      user: result.user,
      organizationId: result.organizationId,
    });
  } catch (e) {
    const code = e instanceof Error ? e.message : 'login_failed';
    await recordPasswordLoginFailure(req, body.email);
    await recordLoginEvent({
      email: body.email,
      provider: 'local',
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      success: false,
    });
    const status =
      code === 'local_auth_disabled' ? 403 : code === 'invalid_credentials' ? 401 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
