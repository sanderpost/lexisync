import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { resolveAuthLang, storedLangCookie } from '@/lib/auth-i18n';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
} from '@/lib/notifications';

export const runtime = 'nodejs';

async function me() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) return null;
  return { userId: session.userId, organizationId: session.organizationId };
}

/**
 * GET /api/notifications: the signed-in user's latest notifications in the current organization
 * (text in their language) and the unread count. Every member may read their own.
 */
export async function GET(req: Request) {
  const who = await me();
  if (!who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await prisma.user.findUnique({
    where: { id: who.userId },
    select: { locale: true },
  });
  const lng = resolveAuthLang({
    userLocale: user?.locale,
    stored: storedLangCookie(req),
    acceptLanguage: req.headers.get('accept-language'),
  });
  return NextResponse.json(await listNotifications(who.userId, who.organizationId, lng), {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * POST /api/notifications { action: 'read', ids: string[] } | { action: 'read_all' }
 * Marks the user's own notifications as read.
 */
export async function POST(req: Request) {
  const who = await me();
  if (!who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; ids?: unknown };
  if (body.action === 'read_all') {
    return NextResponse.json({
      ok: true,
      updated: await markAllNotificationsRead(who.userId, who.organizationId),
    });
  }
  if (
    body.action === 'read' &&
    Array.isArray(body.ids) &&
    body.ids.length > 0 &&
    body.ids.length <= 100 &&
    body.ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 64)
  ) {
    return NextResponse.json({
      ok: true,
      updated: await markNotificationsRead(who.userId, body.ids as string[]),
    });
  }
  return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
}
