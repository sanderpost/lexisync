import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    const namespace = searchParams.get('namespace');
    const language = searchParams.get('language') || 'en';

    if (!projectId || !namespace) {
      return NextResponse.json({ error: 'Missing projectId or namespace' }, { status: 400 });
    }

    const ns = await prisma.namespace.findFirst({
      where: { projectId, name: namespace },
    });
    if (!ns) {
      return NextResponse.json([]);
    }

    const translations = await prisma.translation.findMany({
      where: {
        languageCode: language,
        key: { namespaceId: ns.id },
      },
      include: { key: true },
      orderBy: { key: { identifier: 'asc' } },
    });

    return NextResponse.json(translations);
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body;

    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    let ns = await prisma.namespace.findFirst({
      where: { projectId, name: namespace },
    });
    if (!ns) {
      ns = await prisma.namespace.create({
        data: { name: namespace, projectId },
      });
    }

    let key = await prisma.key.findFirst({
      where: { namespaceId: ns.id, identifier },
    });
    if (!key) {
      key = await prisma.key.create({
        data: { identifier, namespaceId: ns.id },
      });
    }

    const translation = await prisma.translation.upsert({
      where: {
        keyId_languageCode: {
          keyId: key.id,
          languageCode,
        },
      },
      update: { value: String(value) },
      create: {
        keyId: key.id,
        languageCode,
        value: String(value),
      },
    });

    return NextResponse.json(translation);
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}