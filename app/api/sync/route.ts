import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';
import { applySyncBatch, flattenLocaleJson } from '@/lib/sync';
import { utf8Bytes } from '@/lib/limits';

export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const projectId = body.projectId as string;
    const languageCode = (body.languageCode as string) || 'en';
    const payload = body.data as Record<string, unknown>;

    if (!projectId || !payload) {
      return NextResponse.json({ error: 'projectId and data required' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const { hasScope } = await import('@/lib/auth');
    const isSource = languageCode === (project.referenceLng || 'en');
    if (isSource && !hasScope(org, 'source:write')) {
      return NextResponse.json({ error: 'Missing scope: source:write' }, { status: 403 });
    }
    if (!isSource && !hasScope(org, 'translation:write')) {
      return NextResponse.json({ error: 'Missing scope: translation:write' }, { status: 403 });
    }

    const entries = flattenLocaleJson(payload, languageCode);

    const result = await applySyncBatch(projectId, entries, { origin: 'sync' });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}
