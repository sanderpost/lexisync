import prisma from '@/lib/prisma';
import { generateApiKey } from '@/lib/utils';
import { apiKeyPreview, hashApiKey } from '@/lib/api-key-hash';
import { principalFrom, scopesAllowedFor, type Role } from '@/lib/permissions';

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
  /**
   * P2-02: the member who created the credential, as they are now. The credential never does more
   * than this member. Absent for the legacy key and for credentials without a creator.
   */
  creator?: { role: Role | null; languages: string[] } | null;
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
  // Stored keys are SHA-256 hashes (P1-09): compare hashes, never plaintext.
  // P2-08: an API key is not a dashboard login, so TOTP is not checked here.
  const keyHash = hashApiKey(apiKey);
  // Scoped credential first
  const cred = await prisma.apiCredential.findFirst({
    where: { key: keyHash, revokedAt: null },
    include: {
      organization: {
        select: {
          id: true,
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
    let scopes = parseScopes(cred.scopes);
    let creator: AuthOrg['creator'] = null;
    if (cred.createdById) {
      // P2-02: never more than the member who made the key, as their role is today.
      const m = await prisma.membership.findUnique({
        where: {
          userId_organizationId: { userId: cred.createdById, organizationId: cred.organization.id },
        },
        select: { role: true, languages: true },
      });
      const principal = principalFrom(m?.role, m?.languages);
      const allowed = scopesAllowedFor(principal);
      scopes = scopes.filter((s) => allowed.includes(s));
      creator = { role: principal.role, languages: m?.languages ?? [] };
    }
    return {
      id: cred.organization.id,
      apiKey: cred.organization.apiKey,
      publicApiKey: cred.organization.publicApiKey,
      name: cred.organization.name,
      slug: cred.organization.slug,
      scopes,
      credentialId: cred.id,
      legacyKey: false,
      sourceLanguage: cred.sourceLanguage,
      creator,
    };
  }

  const org = await prisma.organization.findFirst({
    where: { apiKey: keyHash },
    select: {
      id: true,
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
  const { generateUniqueOrgSlug } = await import('@/lib/org-slug');
  const slug = await generateUniqueOrgSlug(name, async (candidate) =>
    Boolean(
      await prisma.organization.findUnique({
        where: { slug: candidate },
        select: { id: true },
      }),
    ),
  );

  const apiKey = generateApiKey('sk');
  const publicApiKey = generateApiKey('pub');

  const org = await prisma.organization.create({
    data: {
      name,
      slug,
      apiKey: hashApiKey(apiKey),
      publicApiKey: hashApiKey(publicApiKey),
      apiKeyPreview: apiKeyPreview(apiKey),
      publicApiKeyPreview: apiKeyPreview(publicApiKey),
      onboardingStep: 1,
    },
  });
  // Return the plaintext keys once, for the creation response only.
  return { ...org, apiKey, publicApiKey };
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
  /** User who creates the key (P2-01): removing them from the org revokes it. */
  createdById?: string | null;
}) {
  const scopes = parseScopes(opts.scopes);
  if (!scopes.length) throw new Error('At least one scope required');
  const key = generateApiKey('sk');
  const row = await prisma.apiCredential.create({
    data: {
      organizationId: opts.organizationId,
      projectId: opts.projectId ?? null,
      name: opts.name.trim() || 'API key',
      key: hashApiKey(key),
      keyPreview: apiKeyPreview(key),
      scopes,
      sourceLanguage: (opts.sourceLanguage || 'en').toLowerCase(),
      expiresAt: opts.expiresAt ?? null,
      createdById: opts.createdById ?? null,
    },
  });
  // The plaintext secret is returned once, for the creation response only.
  return { ...row, key };
}
