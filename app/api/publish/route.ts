import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';
import { getSession } from '@/lib/session';
import { publishWithAudit, listPublishEvents } from '@/lib/publish-audit';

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

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { projectId, version, languages } = body as {
      projectId?: string;
      version?: string;
      languages?: string[];
    };

    if (!projectId || !version || !String(version).trim()) {
      return NextResponse.json({ error: 'projectId and version required' }, { status: 400 });
    }
    if (version === 'latest') {
      return NextResponse.json(
        { error: 'version "latest" is reserved for the working copy' },
        { status: 400 }
      );
    }

    const orgFromKey = await requireOrgFromApiKey(req);
    const session = await getSession();
    let organizationId: string | null = orgFromKey?.id ?? null;
    if (!organizationId && session.organizationId) {
      organizationId = session.organizationId;
    }
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Full catalog by default (all languages that have translations / project langs).
    // Optional body.languages filters — never "current UI language only" unless explicitly sent.
    const actor = await actorFromRequest(req, Boolean(orgFromKey));
    const result = await publishWithAudit(
      projectId,
      String(version).trim(),
      actor,
      languages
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
      note: 'Published full catalog to CDN. Floating tag is live immediately (must-revalidate).',
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const orgFromKey = await requireOrgFromApiKey(req);
    const session = await getSession();
    const organizationId = orgFromKey?.id || session.organizationId;
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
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

    const events = await listPublishEvents(projectId, 20);

    return NextResponse.json({
      versions: [...byVersion.values()].map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt,
        languages: [...v.languages],
        namespaces: [...v.namespaces],
      })),
      audit: events,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
