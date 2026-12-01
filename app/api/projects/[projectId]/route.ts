import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: session.organizationId },
  });
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.project.delete({ where: { id: projectId } });
  return NextResponse.json({ ok: true });
}
