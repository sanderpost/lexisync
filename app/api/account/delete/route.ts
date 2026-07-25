import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { emailsMatch, hardDeleteUser } from '@/lib/delete-account';
import { clientIp } from '@/lib/rate-limit';

/**
 * GDPR: authenticated user permanently deletes their own account.
 * Requires body.confirmEmail to match the session user's email exactly (case-insensitive).
 * Cannot delete another user via this route.
 * Writes AuditLog action=account.delete.self before wipe.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { confirmEmail?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const confirmEmail = typeof body.confirmEmail === 'string' ? body.confirmEmail : '';
  if (!confirmEmail.trim()) {
    return NextResponse.json(
      { error: 'Type your account email to confirm deletion' },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true },
  });
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  if (!emailsMatch(confirmEmail, user.email)) {
    return NextResponse.json(
      { error: 'Email confirmation does not match this account' },
      { status: 400 },
    );
  }

  const result = await hardDeleteUser(user.id, {
    action: 'account.delete.self',
    actorUserId: user.id,
    actorEmail: user.email,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  });

  session.destroy();
  await session.save();

  return NextResponse.json({
    ok: true,
    deleted: true,
    deletedUserId: result.deletedUserId,
    deletedOrganizations: result.deletedOrgIds.length,
  });
}
