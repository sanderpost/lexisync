import { NextResponse } from 'next/server';
import {
  registerLocalUser,
  isBootstrapOpen,
  isPasswordLoginDisabled,
  isPublicSignupEnabled,
} from '@/lib/local-auth';
import { recordLoginEvent } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';
import { checkAuthRateLimit } from '@/lib/auth-rate-limit';
import { startLoginSession } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { email?: string; password?: string; name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const limit = await checkAuthRateLimit('register', req, body.email);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    );
  }

  try {
    const bootstrap = await isBootstrapOpen();
    if (!bootstrap && isPasswordLoginDisabled()) {
      return NextResponse.json({ error: 'local_auth_disabled' }, { status: 403 });
    }
    if (!bootstrap && !isPublicSignupEnabled()) {
      return NextResponse.json(
        {
          error: 'signup_closed',
          message: 'Ask a platform admin to create your account.',
        },
        { status: 403 },
      );
    }

    const result = await registerLocalUser({
      email: body.email || '',
      password: body.password || '',
      name: body.name,
      makePlatformAdmin: bootstrap,
    });

    await startLoginSession({
      userId: result.user.id,
      email: result.user.email,
      name: result.user.name || undefined,
      organizationId: result.organizationId,
    });

    await writeAuditLog({
      action: bootstrap ? 'auth.bootstrap_admin' : 'auth.register.local',
      actorUserId: result.user.id,
      actorEmail: result.user.email,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      meta: { bootstrap },
    });
    await recordLoginEvent({
      userId: result.user.id,
      email: result.user.email,
      provider: 'local',
      ip: clientIp(req),
      success: true,
    });

    return NextResponse.json({
      ok: true,
      bootstrap,
      user: result.user,
      organizationId: result.organizationId,
    });
  } catch (e) {
    const code = e instanceof Error ? e.message : 'register_failed';
    const status = code === 'email_taken' ? 409 : code === 'local_auth_disabled' ? 403 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
