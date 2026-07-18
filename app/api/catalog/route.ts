import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';

async function resolveOrgId(req: Request) {
  const org = await requireOrgFromApiKey(req);
  if (org) return org.id;
  const session = await getSession();
  return session.organizationId || null;
}

/** Catalog editor: list keys + translations for a project (working copy). */
export async function GET(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      include: {
        namespaces: {
          include: {
            keys: {
              include: { translations: true },
              orderBy: { identifier: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        },
      },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const languages = new Set<string>([project.referenceLng || 'en']);
    for (const ns of project.namespaces) {
      for (const key of ns.keys) {
        for (const t of key.translations) languages.add(t.languageCode);
      }
    }

    return NextResponse.json({
      project: {
        id: project.id,
        name: project.name,
        referenceLng: project.referenceLng,
      },
      languages: [...languages],
      namespaces: project.namespaces.map((ns) => ({
        name: ns.name,
        keys: ns.keys.map((k) => ({
          id: k.id,
          identifier: k.identifier,
          translations: Object.fromEntries(k.translations.map((t) => [t.languageCode, t.value])),
        })),
      })),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/** Upsert one translation in the working copy (translate UI). */
export async function PATCH(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body;
    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    let ns = await prisma.namespace.findFirst({ where: { projectId, name: namespace } });
    if (!ns) {
      ns = await prisma.namespace.create({ data: { projectId, name: namespace } });
    }
    let key = await prisma.key.findFirst({ where: { namespaceId: ns.id, identifier } });
    if (!key) {
      key = await prisma.key.create({ data: { namespaceId: ns.id, identifier } });
    }

    const translation = await prisma.translation.upsert({
      where: { keyId_languageCode: { keyId: key.id, languageCode } },
      update: { value: String(value) },
      create: { keyId: key.id, languageCode, value: String(value) },
    });

    return NextResponse.json(translation);
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}