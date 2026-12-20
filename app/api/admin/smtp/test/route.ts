import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { isSmtpConfiguredAsync, sendMail } from '@/lib/smtp';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as { to?: unknown };
  const to =
    typeof body?.to === 'string' && body.to.trim() ? body.to.trim().toLowerCase() : admin.email;
  if (!to || !to.includes('@') || to.length > 320) {
    return NextResponse.json({ error: 'invalid_email' }, { status: 400 });
  }

  if (!(await isSmtpConfiguredAsync())) {
    return NextResponse.json({ error: 'smtp_not_configured' }, { status: 400 });
  }

  try {
    await sendMail({
      to,
      subject: 'LexiSync SMTP test email',
      text: [
        'This is a test email sent from your LexiSync platform admin SMTP settings.',
        '',
        'If you received this message, outbound mail delivery is working.',
      ].join('\n'),
    });
    await writeAuditLog({
      action: 'admin.smtp.test',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: { to, ok: true },
    });
    return NextResponse.json({ ok: true, to });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'smtp_send_failed';
    await writeAuditLog({
      action: 'admin.smtp.test',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: { to, ok: false, error: msg.slice(0, 200) },
    });
    return NextResponse.json({ error: 'smtp_send_failed', detail: msg }, { status: 502 });
  }
}
