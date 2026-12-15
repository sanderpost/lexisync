import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, requireSessionAccess, scopesBeyondRole } from '@/lib/authz';
import { createScopedCredential, ALL_SCOPES, parseScopes } from '@/lib/auth';
import { generateApiKey } from '@/lib/utils';
import { apiKeyPreview, hashApiKey } from '@/lib/api-key-hash';
import { writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

/** Legacy org keys + scoped credentials */
export async function GET() {
  const auth = await requireSessionAccess('apikeys.manage');
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const [org, credentials] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { apiKeyPreview: true, publicApiKeyPreview: true, id: true },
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
        keyPreview: true,
      },
    }),
  ]);
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Keys are stored hashed (P1-09): only previews are returned.
  return NextResponse.json({
    id: org.id,
    apiKey: org.apiKeyPreview,
    publicApiKey: org.publicApiKeyPreview,
    availableScopes: ALL_SCOPES,
    credentials: credentials.map((c) => ({
      id: c.id,
      name: c.name,
      scopes: c.scopes,
      revokedAt: c.revokedAt,
      lastUsedAt: c.lastUsedAt,
      createdAt: c.createdAt,
      keyPreview: c.keyPreview,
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
  const auth = await requireSessionAccess('apikeys.manage');
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'rotate') {
    // The organization-wide keys: owners and admins only.
    if (!auth.access.can('org.manage')) return forbidden();
    const which = body.which as string | undefined;
    if (which !== 'secret' && which !== 'public' && which !== 'both') {
      return NextResponse.json({ error: 'which must be secret | public | both' }, { status: 400 });
    }

    const data: {
      apiKey?: string;
      apiKeyPreview?: string;
      publicApiKey?: string;
      publicApiKeyPreview?: string;
    } = {};
    let newSecret: string | undefined;
    let newPublic: string | undefined;
    if (which === 'secret' || which === 'both') {
      newSecret = generateApiKey('sk');
      data.apiKey = hashApiKey(newSecret);
      data.apiKeyPreview = apiKeyPreview(newSecret);
    }
    if (which === 'public' || which === 'both') {
      newPublic = generateApiKey('pub');
      data.publicApiKey = hashApiKey(newPublic);
      data.publicApiKeyPreview = apiKeyPreview(newPublic);
    }

    const org = await prisma.organization.update({
      where: { id: session.organizationId },
      data,
      select: { id: true },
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
      // Plaintext shown once, in this response only.
      apiKey: newSecret ?? null,
      publicApiKey: newPublic ?? null,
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
      { status: 400 },
    );
  }

  // A credential never does more than the member who creates it.
  const beyond = scopesBeyondRole(auth.access, scopes);
  if (beyond.length) return forbidden('Your role does not allow the scopes: ' + beyond.join(', '));

  const row = await createScopedCredential({
    organizationId: auth.organizationId,
    name,
    scopes,
    createdById: auth.userId,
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
  const auth = await requireSessionAccess('apikeys.manage');
  if ('error' in auth) return auth.error;
  const { session } = auth;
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
