import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { clientIp } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let body: { confirmEmail?: string } = {};
  try {
    body = await req.json();
  } catch {}
  const confirmEmail = typeof body.confirmEmail === 'string' ? body.confirmEmail : '';
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { email: true },
  });
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (
    !confirmEmail.trim() ||
    confirmEmail.trim().toLowerCase() !== (user.email || '').toLowerCase()
  ) {
    return NextResponse.json({ error: 'Email confirmation does not match' }, { status: 400 });
  }
  const orgId = session.organizationId;
  await prisma.organization.delete({ where: { id: orgId } });
  session.organizationId = undefined;
  await session.save();
  return NextResponse.json({ ok: true, deletedOrganizationId: orgId });
}
