import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { languageForbidden, resolveCaller } from '@/lib/authz';
import { restoreTranslationRevision } from '@/lib/publish-manifest';

/**
 * GET ?projectId=&keyId=&languageCode=  → revision history
 * GET ?projectId=&issues=1 → open quality issues
 * POST { action: 'restore', revisionId } → restore translation revision to working copy
 */
export async function GET(req: Request) {
  try {
    const caller = await resolveCaller(req, 'read');
    if ('error' in caller) return caller.error;
    const { organizationId } = caller;

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) return NextResponse.json({ error: 'projectId required' }, { status: 400 });

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { id: true, referenceLng: true },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (searchParams.get('issues') === '1') {
      const issues = await prisma.qualityIssue.findMany({
        where: {
          projectId,
          status: searchParams.get('status') || 'open',
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return NextResponse.json({ issues });
    }

    const keyId = searchParams.get('keyId');
    const languageCode = searchParams.get('languageCode');
    if (!keyId) {
      return NextResponse.json({ error: 'keyId required (or issues=1)' }, { status: 400 });
    }

    const [sourceRevisions, translationRevisions] = await Promise.all([
      prisma.sourceRevision.findMany({
        where: { keyId, projectId },
        orderBy: { revision: 'desc' },
        take: 50,
      }),
      prisma.translationRevision.findMany({
        where: {
          keyId,
          projectId,
          ...(languageCode ? { languageCode } : {}),
        },
        orderBy: [{ languageCode: 'asc' }, { revision: 'desc' }],
        take: 100,
      }),
    ]);

    return NextResponse.json({
      projectId,
      keyId,
      referenceLng: project.referenceLng,
      sourceRevisions: sourceRevisions.map((r) => ({
        id: r.id,
        revision: r.revision,
        languageCode: r.languageCode,
        value: r.value,
        valueHash: r.valueHash,
        origin: r.origin,
        actorEmail: r.actorEmail,
        createdAt: r.createdAt.toISOString(),
      })),
      translationRevisions: translationRevisions.map((r) => ({
        id: r.id,
        revision: r.revision,
        languageCode: r.languageCode,
        value: r.value,
        valueHash: r.valueHash,
        origin: r.origin,
        actorEmail: r.actorEmail,
        sourceRevisionId: r.sourceRevisionId,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const caller = await resolveCaller(req, 'translate');
    if ('error' in caller) return caller.error;
    const { organizationId, access } = caller;

    const body = await req.json();
    if (body.action !== 'restore' || !body.revisionId) {
      return NextResponse.json(
        { error: 'action=restore and revisionId required' },
        { status: 400 },
      );
    }

    const rev = await prisma.translationRevision.findFirst({
      where: {
        id: body.revisionId,
        project: { organizationId },
      },
    });
    if (!rev) return NextResponse.json({ error: 'Revision not found' }, { status: 404 });
    if (!access.can('translate', rev.languageCode)) return languageForbidden(rev.languageCode);

    const session = await getSession();
    const result = await restoreTranslationRevision(body.revisionId, {
      userId: session.userId,
      userEmail: session.email,
      source: 'dashboard',
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Internal Server Error' },
      { status: 500 },
    );
  }
}
