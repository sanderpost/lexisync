import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { createScopedCredential } from '@/lib/auth';
import crypto from 'node:crypto';

const STORE: Map<string, any> = (globalThis as any).__lexisyncCliCodes || new Map();
(globalThis as any).__lexisyncCliCodes = STORE;

function sha256Base64Url(input: string) {
  return crypto.createHash('sha256').update(input).digest('base64url');
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code || '');
  const codeVerifier = String(body.code_verifier || '');
  const redirectUri = String(body.redirect_uri || '');

  if (!code || !codeVerifier) {
    return NextResponse.json({ error: 'code and code_verifier required' }, { status: 400 });
  }

  const record = STORE.get(code);
  if (!record) return NextResponse.json({ error: 'invalid code' }, { status: 400 });
  if (record.expiresAt < Date.now()) {
    STORE.delete(code);
    return NextResponse.json({ error: 'expired code' }, { status: 400 });
  }
  if (redirectUri && redirectUri !== record.redirectUri) {
    return NextResponse.json({ error: 'redirect_uri mismatch' }, { status: 400 });
  }
  if (sha256Base64Url(codeVerifier) !== record.codeChallenge) {
    return NextResponse.json({ error: 'invalid code_verifier' }, { status: 400 });
  }

  STORE.delete(code);

  const row = await createScopedCredential({
    organizationId: record.orgId,
    name: 'CLI auth',
    scopes: ['read', 'source:write', 'translation:write'],
    sourceLanguage: 'en',
    createdById: record.userId ?? null,
  });

  return NextResponse.json({
    token: row.key,
    credentialId: row.id,
    scopes: row.scopes,
  });
}
