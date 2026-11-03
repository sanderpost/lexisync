export type ApiScope = 'read' | 'source:write' | 'translation:write' | 'publish' | 'mcp';
export declare const ALL_SCOPES: ApiScope[];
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
export declare function parseScopes(scopes: string[] | undefined | null): ApiScope[];
export declare function hasScope(org: AuthOrg | null | undefined, scope: ApiScope): boolean;
export declare function assertScope(org: AuthOrg, scope: ApiScope): void;
export declare function getOrganizationByKey(apiKey: string): Promise<AuthOrg | null>;
export declare function createOrganization(name: string): Promise<{
    name: string;
    id: string;
    createdAt: Date;
    updatedAt: Date;
    slug: string;
    apiKey: string | null;
    publicApiKey: string | null;
    stripeCustomerId: string | null;
    subscriptionId: string | null;
    subscriptionStatus: string | null;
    subscriptionPriceId: string | null;
    plan: string;
    billingGraceUntil: Date | null;
    billingSuspendedAt: Date | null;
    onboardingStep: number;
    onboardingComplete: boolean;
    aiBudgetMonthlyCents: number | null;
    aiBudgetPerRunCents: number | null;
    aiConcurrency: number;
}>;
export declare function requireOrgFromApiKey(req: Request): Promise<AuthOrg | null>;
export declare function createScopedCredential(opts: {
    organizationId: string;
    name: string;
    scopes: ApiScope[];
    /** Pinned at creation. Updated when the dashboard binds the key to a project. */
    sourceLanguage?: string;
}): Promise<{
    name: string;
    id: string;
    createdAt: Date;
    organizationId: string;
    key: string;
    sourceLanguage: string;
    scopes: string[];
    revokedAt: Date | null;
    lastUsedAt: Date | null;
}>;
