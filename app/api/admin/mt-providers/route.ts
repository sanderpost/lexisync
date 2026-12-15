export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { writeAuditLog } from '@/lib/audit-log';
import { mtKeyStatus, setMtProviderKey, type MtKeyProvider } from '@/lib/i18n-intelligence/mt-keys';

/**
 * GET/PUT /api/admin/mt-providers (P2-06).
 *
 * Platform admin can see whether a DeepL or Google key is stored, and only
 * the last 4 characters. Setting or clearing a key also requires the owner
 * or admin role (org.manage) in the active organization. The key is
 * write-only: it is never returned and never written to the audit log.
 */
type Gate =
  | { ok: false; response: NextResponse }
  | { ok: true; admin: { id: string; email: string | null }; canEdit: boolean };

async function gate(): Promise<Gate> {
  const admin = await requirePlatformAdmin();
  if (!admin) {
    return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  const session = await getSession();
  const access = session.organizationId ? await loadAccess(admin.id, session.organizationId) : null;
  return {
    ok: true,
    admin: { id: admin.id, email: admin.email ?? null },
    canEdit: !!access?.can('org.manage'),
  };
}

export async function GET(): Promise<NextResponse> {
  const who = await gate();
  if (!who.ok) return who.response;
  const providers = await mtKeyStatus();
  return NextResponse.json({ canEdit: who.canEdit, providers });
}

function resolveKey(value: unknown, clear: unknown): string | null | undefined | 'invalid' {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (clear === true || value === null || value === '') return null;
  if (value === undefined) return undefined;
  return 'invalid';
}

export async function PUT(req: Request): Promise<NextResponse> {
  const who = await gate();
  if (!who.ok) return who.response;
  if (!who.canEdit) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  let body: {
    deeplApiKey?: unknown;
    googleApiKey?: unknown;
    clearDeepl?: unknown;
    clearGoogle?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const deepl = resolveKey(body.deeplApiKey, body.clearDeepl);
  const google = resolveKey(body.googleApiKey, body.clearGoogle);
  if (deepl === 'invalid' || google === 'invalid') {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }
  const changes: Record<MtKeyProvider, 'set' | 'cleared' | 'unchanged'> = {
    deepl: deepl === undefined ? 'unchanged' : deepl === null ? 'cleared' : 'set',
    google: google === undefined ? 'unchanged' : google === null ? 'cleared' : 'set',
  };
  await setMtProviderKey('deepl', deepl, who.admin.id);
  await setMtProviderKey('google', google, who.admin.id);
  try {
    await writeAuditLog({
      action: 'admin.mt_providers.update',
      actorUserId: who.admin.id,
      actorEmail: who.admin.email,
      meta: changes,
    });
  } catch {
    /* the key change stands; the audit row is best-effort and holds no secret */
  }
  return NextResponse.json({ ok: true, canEdit: true, providers: await mtKeyStatus() });
}
