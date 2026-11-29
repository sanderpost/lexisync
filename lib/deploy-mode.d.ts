/**
 * Self-host / Docker deploy mode helpers.
 * Vercel SaaS stays the default when these env flags are unset.
 */
/** Explicit self-host flag or Docker compose default. */
export declare function isSelfHosted(): boolean;
/**
 * Local email/password auth.
 * Auto-on when self-hosted and no OAuth providers are configured,
 * or when LOCAL_AUTH=true.
 */
export declare function isLocalAuthEnabled(): boolean;
/**
 * Public self-signup (after first admin exists).
 * Default OFF — platform admin creates accounts.
 */
export declare function isPublicSignupEnabled(): boolean;
/**
 * Default plan for new orgs + effective plan when pricing is off / self-host.
 * Defaults to `pro` on self-host so every account has Pro features.
 */
export declare function defaultPlanId(): 'free' | 'pro';
/** When true, billing gates never force free (self-host Pro forever). */
export declare function forceProFeatures(): boolean;
