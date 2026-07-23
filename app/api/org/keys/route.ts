import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import {
  createScopedCredential,
  ALL_SCOPES,
  parseScopes,
} from '@/lib/auth';
import { generateApiKey } from '@/lib/utils';
import { writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

async function requireSessionOrg() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) return null;
  return session;
}

/** Legacy org keys + scoped credentials */
export async function GET() {
  const session = await requireSessionOrg();
  if (!session?.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [org, credentials] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { apiKey: true, publicApiKey: true, id: true },
    }),
    prisma.apiCredential.findMany({
      where: { organizationId: session.organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        scopes: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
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
      keyPreview: c.key ? `${c.key.slice(0, 6)}…${c.key.slice(-4)}` : null,
    })),
  });
}

/**
 * Rotate org keys and/or create scoped credential.
 *
 * Body:
 * - { action: 'rotate', which: 'secret' | 'public' | 'both' }
 * - { name, scopes } → create scoped credential (legacy POST)
 */
export async function POST(req: Request) {
  const session = await requireSessionOrg();
  if (!session?.organizationId || !session.userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'rotate') {
    const which = body.which as string | undefined;
    if (which !== 'secret' && which !== 'public' && which !== 'both') {
      return NextResponse.json(
        { error: 'which must be secret | public | both' },
        { status: 400 }
      );
    }

    const data: { apiKey?: string; publicApiKey?: string } = {};
    if (which === 'secret' || which === 'both') data.apiKey = generateApiKey('sk');
    if (which === 'public' || which === 'both') data.publicApiKey = generateApiKey('pub');

    const org = await prisma.organization.update({
      where: { id: session.organizationId },
      data,
      select: { id: true, apiKey: true, publicApiKey: true },
    });

    await writeAuditLog({
      action: 'org.keys.rotate',
      actorUserId: session.userId,
      actorEmail: session.email || null,
      targetUserId: session.userId,
      targetEmail: session.email || null,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      meta: {
        organizationId: session.organizationId,
        which,
        rotatedSecret: which === 'secret' || which === 'both',
        rotatedPublic: which === 'public' || which === 'both',
      },
    });

    return NextResponse.json({
      ok: true,
      which,
      apiKey: org.apiKey,
      publicApiKey: org.publicApiKey,
      note:
        which === 'secret' || which === 'both'
          ? 'Update CLI/CI env vars (LEXISYNC_API_KEY). Old secret stops working immediately.'
          : 'Old public key stops working immediately.',
    });
  }

  // Create scoped credential
  const name = String(body.name || 'Scoped key').trim();
  const scopes = parseScopes(body.scopes as string[]);
  if (!scopes.length) {
    return NextResponse.json(
      { error: `scopes required (one of: ${ALL_SCOPES.join(', ')})` },
      { status: 400 }
    );
  }

  const row = await createScopedCredential({
    organizationId: session.organizationId,
    name,
    scopes,
  });
  return NextResponse.json({
    id: row.id,
    name: row.name,
    scopes: row.scopes,
    key: row.key,
    createdAt: row.createdAt,
  });
}

/** Revoke scoped credential */
export async function DELETE(req: Request) {
  const session = await requireSessionOrg();
  if (!session?.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const row = await prisma.apiCredential.findFirst({
    where: { id, organizationId: session.organizationId },
  });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.apiCredential.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  return NextResponse.json({ ok: true, revoked: true });
}
