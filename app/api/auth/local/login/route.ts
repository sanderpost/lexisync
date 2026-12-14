import { NextResponse } from 'next/server';
import { loginLocalUser } from '@/lib/local-auth';
import { getSession, stampSessionIssued } from '@/lib/session';
import { recordLoginEvent } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  try {
    const result = await loginLocalUser({
      email: body.email || '',
      password: body.password || '',
    });
    const session = await getSession();
    session.userId = result.user.id;
    session.email = result.user.email;
    session.name = result.user.name || undefined;
    session.image = result.user.image || undefined;
    session.organizationId = result.organizationId;
    session.isLoggedIn = true;
    stampSessionIssued(session);
    await session.save();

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
