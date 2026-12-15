import { NextResponse } from 'next/server';
import { requireSessionAccess } from '@/lib/authz';
import prisma from '@/lib/prisma';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const auth = await requireSessionAccess('project.manage');
  if ('error' in auth) return auth.error;
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: auth.organizationId },
  });
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.project.delete({ where: { id: projectId } });
  return NextResponse.json({ ok: true });
}
