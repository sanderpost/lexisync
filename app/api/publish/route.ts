import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey, hasScope, type AuthOrg } from '@/lib/auth';
import { getSession } from '@/lib/session';
import {
  publishWithAudit,
  listPublishEvents,
  listManifests,
  rollbackPublish,
} from '@/lib/publish-audit';
import { drainOutbox } from '@/lib/outbox';

async function actorFromRequest(req: Request, hasApiKey: boolean) {
  const session = await getSession();
  if (session.isLoggedIn && session.userId) {
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    return {
      userId: session.userId,
      userEmail: user?.email || session.email || null,
      userName: user?.name || null,
      source: 'dashboard' as const,
    };
  }
  return {
    userId: null,
    userEmail: null,
    userName: null,
    source: hasApiKey ? ('api' as const) : ('dashboard' as const),
  };
}

async function resolveOrg(req: Request): Promise<AuthOrg | { id: string } | null> {
  const orgFromKey = await requireOrgFromApiKey(req);
  if (orgFromKey) return orgFromKey;
  const session = await getSession();
  if (session.organizationId) return { id: session.organizationId };
  return null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { projectId, version, languages, idempotencyKey, action, manifestId, targetVersion } =
      body as {
        projectId?: string;
        version?: string;
        languages?: string[];
        idempotencyKey?: string;
        /** publish (default) | rollback | retry_outbox */
        action?: string;
        manifestId?: string;
        targetVersion?: string;
      };

    const org = await resolveOrg(req);
    if (!org) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Scoped key checks
    if ('scopes' in org && org.scopes) {
      if ((action === 'rollback' || !action || action === 'publish') && !hasScope(org as AuthOrg, 'publish')) {
        return NextResponse.json({ error: 'Missing scope: publish' }, { status: 403 });
      }
    }

    if (action === 'retry_outbox') {
      const results = await drainOutbox(20);
      return NextResponse.json({ ok: true, results });
    }

    if (action === 'rollback') {
      if (!manifestId) {
        return NextResponse.json({ error: 'manifestId required for rollback' }, { status: 400 });
      }
      const manifest = await prisma.publicationManifest.findFirst({
        where: {
          id: manifestId,
          project: { organizationId: org.id },
        },
      });
      if (!manifest) return NextResponse.json({ error: 'Manifest not found' }, { status: 404 });

      const actor = await actorFromRequest(req, 'scopes' in org);
      const result = await rollbackPublish(manifestId, actor, targetVersion);
      return NextResponse.json({
        ok: true,
        action: 'rollback',
        ...result,
        note: 'CDN restored from prior manifest snapshots without editing working-copy translations.',
      });
    }

    if (!projectId || !version || !String(version).trim()) {
      return NextResponse.json({ error: 'projectId and version required' }, { status: 400 });
    }
    if (version === 'latest') {
      return NextResponse.json(
        { error: 'version "latest" is reserved for the working copy' },
        { status: 400 }
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const actor = await actorFromRequest(req, 'scopes' in org);
    const result = await publishWithAudit(
      projectId,
      String(version).trim(),
      actor,
      languages,
      { idempotencyKey }
    );

    const { appCdnSliceUrl, appCdnLanguagesUrl, publicCdnBase } = await import('@/lib/cdn-storage');
    const firstNs = result.namespaces[0] || 'common';
    const firstLng = result.languages[0] || 'en';

    return NextResponse.json({
      ok: true,
      ...result,
      cdnBase: publicCdnBase(),
      cdnTagUrl: appCdnSliceUrl(projectId, result.version, firstLng, firstNs),
      cdnLanguagesUrl: appCdnLanguagesUrl(projectId, result.version),
      note: 'Published via PublicationManifest + outbox. Retry with same idempotencyKey is safe.',
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const org = await resolveOrg(req);
    if (!org) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const wantAudit = searchParams.get('audit') === '1' || searchParams.get('audit') === 'true';
    if (wantAudit) {
      const events = await listPublishEvents(projectId, Number(searchParams.get('limit') || 50));
      return NextResponse.json({ events });
    }

    if (searchParams.get('manifests') === '1') {
      const manifests = await listManifests(projectId, Number(searchParams.get('limit') || 30));
      return NextResponse.json({ manifests });
    }

    const rows = await prisma.publishedCatalog.findMany({
      where: { projectId },
      select: { version: true, languageCode: true, namespace: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
    });

    const byVersion = new Map<
      string,
      { version: string; publishedAt: string; languages: Set<string>; namespaces: Set<string> }
    >();
    for (const r of rows) {
      let v = byVersion.get(r.version);
      if (!v) {
        v = {
          version: r.version,
          publishedAt: r.publishedAt.toISOString(),
          languages: new Set(),
          namespaces: new Set(),
        };
        byVersion.set(r.version, v);
      }
      v.languages.add(r.languageCode);
      v.namespaces.add(r.namespace);
    }

    const [events, manifests] = await Promise.all([
      listPublishEvents(projectId, 20),
      listManifests(projectId, 20),
    ]);

    return NextResponse.json({
      versions: [...byVersion.values()].map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt,
        languages: [...v.languages],
        namespaces: [...v.namespaces],
      })),
      audit: events,
      manifests,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
