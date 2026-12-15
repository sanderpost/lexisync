import { apiError, apiOk, corsPreflight } from '@/lib/api';
import { inviteMember, listMembers } from '@/lib/members';
import { keyActor, requireOwnerKey } from '@/lib/members-api';
import { appBaseUrl } from '@/lib/password-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return corsPreflight();
}

/** GET /api/v1/members — members and pending invitations. */
export async function GET(req: Request) {
  const auth = await requireOwnerKey(req);
  if ('error' in auth) return auth.error;
  return apiOk(await listMembers(auth.org.id));
}

/** POST /api/v1/members { email, role } — invite; returns the single-use link. */
export async function POST(req: Request) {
  const auth = await requireOwnerKey(req);
  if ('error' in auth) return auth.error;
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
    role?: unknown;
    languages?: unknown;
  } | null;
  if (!body) return apiError('invalid_json', 'Body must be JSON.', 400);
  const result = await inviteMember({
    organizationId: auth.org.id,
    email: body.email,
    role: body.role ?? 'viewer',
    languages: body.languages,
    actor: keyActor(req),
    baseUrl: appBaseUrl(req),
  });
  if (!result.ok) return apiError(result.error, result.message ?? result.error, result.status);
  return apiOk(
    { invitation: result.invitation, url: result.url, emailed: result.emailed },
    { status: 201 },
  );
}
