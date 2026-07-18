import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';
import { getSession } from '@/lib/session';
import { publishProjectVersion } from '@/lib/catalog';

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
      return NextResponse.json({ error: 'version "latest" is reserved for the working copy' }, { status: 400 });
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

    const result = await publishProjectVersion(projectId, String(version).trim(), languages);
    return NextResponse.json({ ok: true, ...result });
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

    const rows = await prisma.publishedCatalog.findMany({
      where: { projectId },
      select: { version: true, languageCode: true, namespace: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
    });

    const byVersion = new Map<string, { version: string; publishedAt: string; languages: Set<string>; namespaces: Set<string> }>();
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

    return NextResponse.json(
      [...byVersion.values()].map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt,
        languages: [...v.languages],
        namespaces: [...v.namespaces],
      }))
    );
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}