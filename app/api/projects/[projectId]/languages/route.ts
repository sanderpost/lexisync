import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionAccess } from '@/lib/authz';

async function ensureProjectOwnership(session: { organizationId: string }, projectId: string) {
  return prisma.project.findFirst({
    where: { id: projectId, organizationId: session.organizationId },
    select: { id: true },
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const auth = await requireSessionAccess('project.manage');
  if ('error' in auth) return auth.error;
  const ok = await ensureProjectOwnership({ organizationId: auth.organizationId }, projectId);
  if (!ok) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const code = String(body.code || '')
    .trim()
    .toLowerCase();
  const name = String(body.name || '').trim();
  if (!code) return NextResponse.json({ error: 'code required' }, { status: 400 });
  const exists = await prisma.projectLanguage.findUnique({
    where: { projectId_code: { projectId, code } },
  });
  if (exists) return NextResponse.json({ error: 'Already added' }, { status: 409 });
  await prisma.projectLanguage.create({ data: { projectId, code, name: name || code } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const auth = await requireSessionAccess('project.manage');
  if ('error' in auth) return auth.error;
  const ok = await ensureProjectOwnership({ organizationId: auth.organizationId }, projectId);
  if (!ok) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const code = String(body.code || '')
    .trim()
    .toLowerCase();
  if (!code) return NextResponse.json({ error: 'code required' }, { status: 400 });
  const lang = await prisma.projectLanguage.findUnique({
    where: { projectId_code: { projectId, code } },
  });
  if (!lang) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (lang.isSource)
    return NextResponse.json({ error: 'Source language cannot be removed' }, { status: 400 });
  await prisma.projectLanguage.delete({ where: { id: lang.id } });
  return NextResponse.json({ ok: true });
}
