import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { getSmtpSettingsForAdmin, saveSmtpSettings, type SaveSmtpInput } from '@/lib/smtp-settings';
import { resetSmtpTransportCache } from '@/lib/smtp';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const settings = await getSmtpSettingsForAdmin();
  return NextResponse.json({ settings }, { headers: { 'cache-control': 'no-store' } });
}

export async function PUT(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let body: SaveSmtpInput;
  try {
    body = (await req.json()) as SaveSmtpInput;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  try {
    const { settings, passwordUpdated } = await saveSmtpSettings(body, admin.id);
    resetSmtpTransportCache();

    await writeAuditLog({
      action: 'admin.smtp.update',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: {
        enabled: settings.enabled,
        host: settings.host,
        port: settings.port,
        username: settings.username,
        from: settings.from,
        tlsMode: settings.tlsMode,
        hasPassword: settings.hasPassword,
        passwordUpdated,
      },
    });

    return NextResponse.json({ ok: true, settings }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const code = e instanceof Error ? e.message : 'smtp_save_failed';
    const status =
      code === 'invalid_port' || code === 'invalid_host' || code === 'invalid_from' ? 400 : 500;
    return NextResponse.json({ error: code }, { status });
  }
}
