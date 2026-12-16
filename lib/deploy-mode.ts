/**
 * Self-host / Docker deploy mode helpers.
 * When these env flags are unset the app runs in plain (non-Docker) mode.
 */

function truthy(v: string | undefined | null): boolean {
  if (!v) return false;
  const s = v.trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'on' || s === 'yes';
}

/** Explicit self-host flag or Docker compose default. */
export function isSelfHosted(): boolean {
  if (truthy(process.env.SELF_HOSTED) || truthy(process.env.LEXISYNC_SELF_HOSTED)) return true;
  if ((process.env.DEPLOY_MODE || '').toLowerCase() === 'selfhost') return true;
  if ((process.env.DEPLOY_MODE || '').toLowerCase() === 'self-hosted') return true;
  // Heuristic: filesystem CDN driver is the Docker default
  if ((process.env.CDN_STORAGE || '').toLowerCase() === 'fs') return true;
  return false;
}

/**
 * Local email/password auth.
 * Auto-on when self-hosted and no OAuth providers are configured,
 * or when LOCAL_AUTH=true.
 */
export function isLocalAuthEnabled(): boolean {
  if (truthy(process.env.LOCAL_AUTH) || truthy(process.env.ENABLE_LOCAL_AUTH)) return true;
  if (truthy(process.env.LOCAL_AUTH_DISABLED)) return false;
  if (!isSelfHosted()) return false;
  // OAuth present?
  const hasOauth =
    Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) ||
    Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) ||
    Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
  return !hasOauth;
}

/**
 * P2-09: turn password sign-in off. Unset (or any value other than 1/true/on/yes)
 * leaves the current local-auth behaviour unchanged. Instance administrators can
 * still use a password, and the first account on an empty database can still be
 * created, so the instance cannot lock itself out. Unset the variable to turn
 * password sign-in back on for everyone.
 */
export function isPasswordLoginDisabled(): boolean {
  const value = (process.env.PASSWORD_LOGIN_DISABLED || '').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'on' || value === 'yes';
}

/**
 * Public self-signup (after first admin exists).
 * Default OFF — platform admin creates accounts.
 */
export function isPublicSignupEnabled(): boolean {
  return truthy(process.env.ALLOW_PUBLIC_SIGNUP) || truthy(process.env.PUBLIC_SIGNUP);
}
