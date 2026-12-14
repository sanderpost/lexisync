import { NextResponse } from 'next/server';
import { registerLocalUser, isBootstrapOpen, isPublicSignupEnabled } from '@/lib/local-auth';
import { getSession, stampSessionIssued } from '@/lib/session';
import { recordLoginEvent } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { email?: string; password?: string; name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  try {
    const bootstrap = await isBootstrapOpen();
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

    const session = await getSession();
    session.userId = result.user.id;
    session.email = result.user.email;
    session.name = result.user.name || undefined;
    session.organizationId = result.organizationId;
    session.isLoggedIn = true;
    stampSessionIssued(session);
    await session.save();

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
