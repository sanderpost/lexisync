import { apiError, apiOk, corsPreflight } from '@/lib/api';
import { revokeInvitation } from '@/lib/members';
import { keyActor, requireOwnerKey } from '@/lib/members-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return corsPreflight();
}

/** DELETE /api/v1/invitations/{id} — revoke a pending invitation. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOwnerKey(req);
  if ('error' in auth) return auth.error;
  const { id } = await params;
  const result = await revokeInvitation({
    organizationId: auth.org.id,
    invitationId: id,
    actor: keyActor(req),
  });
  if (!result.ok) return apiError(result.error, result.message ?? result.error, result.status);
  return apiOk({ ok: true });
}
