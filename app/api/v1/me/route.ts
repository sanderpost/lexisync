import { authenticateRequest, apiOk, apiError, corsPreflight } from '@/lib/api';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

/** Who am I — validate key for agents. */
export async function GET(req: Request) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  return apiOk({
    organization: {
      id: auth.org.id,
      name: auth.org.name,
      slug: auth.org.slug,
      plan: auth.org.plan,
    },
    scope: auth.org.scope,
  });
}
