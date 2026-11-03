/**
 * Self-host / Docker deploy mode helpers.
 * Vercel SaaS stays the default when these env flags are unset.
 */
function truthy(v) {
    if (!v)
        return false;
    const s = v.trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'on' || s === 'yes';
}
/** Explicit self-host flag or Docker compose default. */
export function isSelfHosted() {
    if (truthy(process.env.SELF_HOSTED) || truthy(process.env.LEXISYNC_SELF_HOSTED))
        return true;
    if ((process.env.DEPLOY_MODE || '').toLowerCase() === 'selfhost')
        return true;
    if ((process.env.DEPLOY_MODE || '').toLowerCase() === 'self-hosted')
        return true;
    // Heuristic: filesystem CDN driver is the Docker default
    if ((process.env.CDN_STORAGE || '').toLowerCase() === 'fs')
        return true;
    return false;
}
/**
 * Local email/password auth.
 * Auto-on when self-hosted and no OAuth providers are configured,
 * or when LOCAL_AUTH=true.
 */
export function isLocalAuthEnabled() {
    if (truthy(process.env.LOCAL_AUTH) || truthy(process.env.ENABLE_LOCAL_AUTH))
        return true;
    if (truthy(process.env.LOCAL_AUTH_DISABLED))
        return false;
    if (!isSelfHosted())
        return false;
    // OAuth present?
    const hasOauth = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) ||
        Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) ||
        Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
    return !hasOauth;
}
/**
 * Public self-signup (after first admin exists).
 * Default OFF — platform admin creates accounts.
 */
export function isPublicSignupEnabled() {
    return truthy(process.env.ALLOW_PUBLIC_SIGNUP) || truthy(process.env.PUBLIC_SIGNUP);
}
/**
 * Default plan for new orgs + effective plan when pricing is off / self-host.
 * Defaults to `pro` on self-host so every account has Pro features.
 */
export function defaultPlanId() {
    const raw = (process.env.SELF_HOST_DEFAULT_PLAN || process.env.DEFAULT_PLAN || '').toLowerCase();
    if (raw === 'free')
        return 'free';
    if (raw === 'pro')
        return 'pro';
    // Self-host without SaaS pricing → Pro for everyone
    if (isSelfHosted())
        return 'pro';
    try {
        // Avoid circular import issues — inline pricing check
        const v = process.env.NEXT_PUBLIC_FEATURE_PRICING ?? process.env.FEATURE_PRICING ?? 'false';
        const pricingOn = v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'on';
        if (!pricingOn)
            return 'pro';
    }
    catch {
        /* ignore */
    }
    return 'free';
}
/** When true, billing gates never force free (self-host Pro forever). */
export function forceProFeatures() {
    if (truthy(process.env.FORCE_PRO_FEATURES))
        return true;
    if (isSelfHosted() && defaultPlanId() === 'pro')
        return true;
    const v = process.env.NEXT_PUBLIC_FEATURE_PRICING ?? process.env.FEATURE_PRICING ?? 'false';
    const pricingOn = v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'on';
    // SaaS with pricing off → treat everyone as Pro
    if (!pricingOn && !process.env.STRIPE_SECRET_KEY)
        return true;
    return false;
}
