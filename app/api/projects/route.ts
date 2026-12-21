import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

/** ED-24 / NAV-01: lightweight project list (id, name, orgSlug) for sidebar and search modal. */
export async function GET() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const [org, projects] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, slug: true },
    }),
    prisma.project.findMany({
      where: { organizationId: session.organizationId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  const orgSlug = org?.slug ?? '';
  return NextResponse.json({
    orgSlug,
    orgName: org?.name ?? '',
    projects: projects.map((p) => ({ ...p, orgSlug })),
  });
}
