import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { isSmtpConfiguredAsync } from '@/lib/smtp';
import {
  isNotificationChannel,
  isNotificationType,
  loadPreferences,
  setPreference,
} from '@/lib/notifications';

export const runtime = 'nodejs';

async function me() {
  const session = await getSession();
  return session.isLoggedIn && session.userId ? session.userId : null;
}

/**
 * GET /api/account/notification-preferences: the signed-in user's matrix (every event type and
 * channel, on unless switched off) and whether email is set up on this instance.
 */
export async function GET() {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(
    { preferences: await loadPreferences(userId), smtp: await isSmtpConfiguredAsync() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

/** PUT /api/account/notification-preferences { type, channel, enabled } for the signed-in user. */
export async function PUT(req: Request) {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    type?: unknown;
    channel?: unknown;
    enabled?: unknown;
  };
  if (
    !isNotificationType(body.type) ||
    !isNotificationChannel(body.channel) ||
    typeof body.enabled !== 'boolean'
  ) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  await setPreference(userId, body.type, body.channel, body.enabled);
  return NextResponse.json({
    ok: true,
    type: body.type,
    channel: body.channel,
    enabled: body.enabled,
  });
}
