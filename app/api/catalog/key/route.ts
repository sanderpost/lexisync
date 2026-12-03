import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';
import { hasKeyMetadata, keyMetadataOut, parseKeyMetadata } from '@/lib/key-metadata';

async function resolveOrgId(req: Request) {
  const org = await requireOrgFromApiKey(req);
  if (org) return org.id;
  const session = await getSession();
  return session.organizationId || null;
}

/**
 * PATCH /api/catalog/key — edit key metadata (Editor v2 ED-7 Context panel).
 *
 * Body: { projectId, keyId, description?, maxLength?, tags? }
 * Only the fields present are changed; null clears description / maxLength.
 */
export async function PATCH(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.projectId !== 'string' || typeof body.keyId !== 'string') {
      return NextResponse.json({ error: 'projectId and keyId required' }, { status: 400 });
    }
    const meta = parseKeyMetadata({
      description: body.description,
      maxLength: body.maxLength,
      tags: body.tags,
    });
    if (!meta.ok) return NextResponse.json({ error: meta.error }, { status: 400 });
    if (!hasKeyMetadata(meta.value)) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const key = await prisma.key.findFirst({
      where: {
        id: body.keyId,
        namespace: { projectId: body.projectId, project: { organizationId } },
      },
      select: { id: true },
    });
    if (!key) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const updated = await prisma.key.update({ where: { id: key.id }, data: meta.value });
    return NextResponse.json({
      id: updated.id,
      identifier: updated.identifier,
      ...keyMetadataOut(updated),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
