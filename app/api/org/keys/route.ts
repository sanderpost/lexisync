import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

/** Returns full API keys once for onboarding / settings */
export async function GET() {
  const session = await getSession();
  if (!session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { apiKey: true, publicApiKey: true, id: true },
  });
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  return NextResponse.json(org);
}