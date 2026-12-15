import { apiError, apiOk, corsPreflight } from '@/lib/api';
import { changeMemberRole, removeMember } from '@/lib/members';
import { keyActor, requireOwnerKey } from '@/lib/members-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ userId: string }> };

/** PATCH /api/v1/members/{userId} { role } */
export async function PATCH(req: Request, { params }: Ctx) {
  const auth = await requireOwnerKey(req);
  if ('error' in auth) return auth.error;
  const body = (await req.json().catch(() => null)) as {
    role?: unknown;
    languages?: unknown;
  } | null;
  if (!body) return apiError('invalid_json', 'Body must be JSON.', 400);
  const { userId } = await params;
  const result = await changeMemberRole({
    organizationId: auth.org.id,
    userId,
    role: body.role,
    languages: body.languages,
    actor: keyActor(req),
  });
  if (!result.ok) return apiError(result.error, result.message ?? result.error, result.status);
  return apiOk({ ok: true, role: result.role, languages: result.languages });
}

/** DELETE /api/v1/members/{userId} — removes the member and revokes the keys they created. */
export async function DELETE(req: Request, { params }: Ctx) {
  const auth = await requireOwnerKey(req);
  if ('error' in auth) return auth.error;
  const { userId } = await params;
  const result = await removeMember({
    organizationId: auth.org.id,
    userId,
    actor: keyActor(req),
  });
  if (!result.ok) return apiError(result.error, result.message ?? result.error, result.status);
  return apiOk({ ok: true, revokedKeys: result.revokedKeys });
}
