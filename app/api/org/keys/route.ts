import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { createScopedCredential, ALL_SCOPES, type ApiScope, parseScopes } from '@/lib/auth';

async function requireOrgId() {
  const session = await getSession();
  if (!session.organizationId) return null;
  return session.organizationId;
}

/** Legacy org keys + scoped credentials */
export async function GET() {
  const organizationId = await requireOrgId();
  if (!organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [org, credentials] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { apiKey: true, publicApiKey: true, id: true },
    }),
    prisma.apiCredential.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        scopes: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
        // never return full key after creation
        key: true,
      },
    }),
  ]);
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  return NextResponse.json({
    ...org,
    availableScopes: ALL_SCOPES,
    credentials: credentials.map((c) => ({
      id: c.id,
      name: c.name,
      scopes: c.scopes,
      revokedAt: c.revokedAt,
      lastUsedAt: c.lastUsedAt,
      createdAt: c.createdAt,
      /** Masked — full key only returned at creation time */
      keyPreview: c.key ? `${c.key.slice(0, 6)}…${c.key.slice(-4)}` : null,
    })),
  });
}

/** Create scoped credential */
export async function POST(req: Request) {
  const organizationId = await requireOrgId();
  if (!organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const name = String(body.name || 'Scoped key').trim();
  const scopes = parseScopes(body.scopes as string[]);
  if (!scopes.length) {
    return NextResponse.json(
      { error: `scopes required (one of: ${ALL_SCOPES.join(', ')})` },
      { status: 400 }
    );
  }

  const row = await createScopedCredential({ organizationId, name, scopes });
  return NextResponse.json({
    id: row.id,
    name: row.name,
    scopes: row.scopes,
    /** Shown once */
    key: row.key,
    createdAt: row.createdAt,
  });
}

/** Revoke scoped credential */
export async function DELETE(req: Request) {
  const organizationId = await requireOrgId();
  if (!organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const row = await prisma.apiCredential.findFirst({
    where: { id, organizationId },
  });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.apiCredential.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  return NextResponse.json({ ok: true, revoked: true });
}
