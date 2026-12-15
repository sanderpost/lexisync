import { apiError, authenticateRequest, type ApiOrg } from '@/lib/api';
import { clientIp } from '@/lib/rate-limit';
import type { MemberActor } from '@/lib/members';

/**
 * Member management over /api/v1 is for the organization's full-access secret key only (sk_,
 * legacy key): public keys and scoped credentials are refused, so a CI key cannot read or change
 * the team.
 */
export async function requireOwnerKey(req: Request) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth;
  if (!auth.org.legacyKey) {
    return {
      error: apiError('forbidden', 'Members need the organization secret key (sk_…).', 403),
    };
  }
  return auth as { org: ApiOrg };
}

export function keyActor(req: Request): MemberActor {
  return {
    userId: null,
    email: null,
    role: 'owner',
    via: 'api',
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  };
}
