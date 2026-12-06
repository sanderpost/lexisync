import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

/** ED-24: lightweight project list (id + name) for the app sidebar. */
export async function GET() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const projects = await prisma.project.findMany({
    where: { organizationId: session.organizationId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  return NextResponse.json({ projects });
}
