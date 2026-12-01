import prisma from '@/lib/prisma';
import { generateApiKey } from '@/lib/utils';
import { defaultPlanId } from '@/lib/deploy-mode';

export type ApiScope = 'read' | 'source:write' | 'translation:write' | 'publish' | 'mcp';

export const ALL_SCOPES: ApiScope[] = [
  'read',
  'source:write',
  'translation:write',
  'publish',
  'mcp',
];

export type AuthOrg = {
  id: string;
  plan: string;
  apiKey: string | null;
  publicApiKey: string | null;
  name: string;
  slug: string;
  scopes: ApiScope[];
  credentialId: string | null;
  /** true when using legacy org.apiKey (full access) */
  legacyKey: boolean;
  /**
   * Source language pinned on the API credential used. Null when using the
   * legacy org.apiKey (which gets all orgs/projects — no single source).
   * Source-language writes via /api/translations are validated against this.
   */
  sourceLanguage: string | null;
};

export function parseScopes(scopes: string[] | undefined | null): ApiScope[] {
  if (!scopes?.length) return [];
  const allowed = new Set(ALL_SCOPES);
  return scopes.filter((s): s is ApiScope => allowed.has(s as ApiScope));
}

export function hasScope(org: AuthOrg | null | undefined, scope: ApiScope): boolean {
  if (!org) return false;
  return org.scopes.includes(scope);
}

export function assertScope(org: AuthOrg, scope: ApiScope) {
  if (!hasScope(org, scope)) {
    const err = new Error(`Missing required scope: ${scope}`);
    (err as Error & { status: number }).status = 403;
    throw err;
  }
}

export async function getOrganizationByKey(apiKey: string): Promise<AuthOrg | null> {
  // Scoped credential first
  const cred = await prisma.apiCredential.findFirst({
    where: { key: apiKey, revokedAt: null },
    include: {
      organization: {
        select: {
          id: true,
          plan: true,
          apiKey: true,
          publicApiKey: true,
          name: true,
          slug: true,
        },
      },
    },
  });
  if (cred) {
    await prisma.apiCredential.update({
      where: { id: cred.id },
      data: { lastUsedAt: new Date() },
    });
    return {
      id: cred.organization.id,
      plan: cred.organization.plan,
      apiKey: cred.organization.apiKey,
      publicApiKey: cred.organization.publicApiKey,
      name: cred.organization.name,
      slug: cred.organization.slug,
      scopes: parseScopes(cred.scopes),
      credentialId: cred.id,
      legacyKey: false,
      sourceLanguage: cred.sourceLanguage,
    };
  }

  const org = await prisma.organization.findFirst({
    where: { apiKey },
    select: {
      id: true,
      plan: true,
      apiKey: true,
      publicApiKey: true,
      name: true,
      slug: true,
    },
  });
  if (!org) return null;
  return {
    ...org,
    scopes: [...ALL_SCOPES],
    credentialId: null,
    legacyKey: true,
    // Legacy keys aren't pinned to a project sourceLanguage; validation is
    // done per-project against project.sourceLanguage instead.
    sourceLanguage: null,
  };
}

export async function createOrganization(name: string) {
  const { slugify } = await import('@/lib/utils');
  const baseSlug = slugify(name) || 'org';
  let slug = baseSlug;
  let n = 0;
  while (await prisma.organization.findUnique({ where: { slug } })) {
    n += 1;
    slug = `${baseSlug}-${n}`;
  }

  const apiKey = generateApiKey('sk');
  const publicApiKey = generateApiKey('pub');

  return prisma.organization.create({
    data: {
      name,
      slug,
      apiKey,
      publicApiKey,
      plan: defaultPlanId(),
      subscriptionStatus: defaultPlanId() === 'pro' ? 'active' : null,
      onboardingStep: 1,
    },
  });
}

export async function requireOrgFromApiKey(req: Request): Promise<AuthOrg | null> {
  const apiKey = req.headers.get('x-api-key');
  if (!apiKey) return null;
  return getOrganizationByKey(apiKey);
}

export async function createScopedCredential(opts: {
  organizationId: string;
  name: string;
  scopes: ApiScope[];
  /** Optional project binding. */
  projectId?: string | null;
  /** Optional expiration. */
  expiresAt?: Date | null;
  /** Pinned at creation. Updated when the dashboard binds the key to a project. */
  sourceLanguage?: string;
}) {
  const scopes = parseScopes(opts.scopes);
  if (!scopes.length) throw new Error('At least one scope required');
  const key = generateApiKey('sk');
  const row = await prisma.apiCredential.create({
    data: {
      organizationId: opts.organizationId,
      projectId: opts.projectId ?? null,
      name: opts.name.trim() || 'API key',
      key,
      scopes,
      sourceLanguage: (opts.sourceLanguage || 'en').toLowerCase(),
      expiresAt: opts.expiresAt ?? null,
    },
  });
  return row;
}
