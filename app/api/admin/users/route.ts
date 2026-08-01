import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { adminCreateLocalUser, isLocalAuthEnabled } from '@/lib/local-auth';
import { writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Platform admin creates a local email/password account (self-host). */
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (!isLocalAuthEnabled()) {
    return NextResponse.json(
      { error: 'local_auth_disabled', message: 'Enable LOCAL_AUTH or run without OAuth.' },
      { status: 400 },
    );
  }

  let body: {
    email?: string;
    password?: string;
    name?: string;
    makePlatformAdmin?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  try {
    const result = await adminCreateLocalUser({
      email: body.email || '',
      password: body.password || '',
      name: body.name,
      makePlatformAdmin: Boolean(body.makePlatformAdmin),
    });

    await writeAuditLog({
      action: 'admin.user.create',
      actorUserId: admin.id,
      actorEmail: admin.email,
      targetUserId: result.user.id,
      targetEmail: result.user.email,
      targetName: result.user.name,
      ip: clientIp(req),
      meta: {
        makePlatformAdmin: result.user.isPlatformAdmin,
        local: true,
      },
    });

    return NextResponse.json({
      ok: true,
      user: result.user,
      organizationId: result.organizationId,
    });
  } catch (e) {
    const code = e instanceof Error ? e.message : 'create_failed';
    const status = code === 'email_taken' ? 409 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
