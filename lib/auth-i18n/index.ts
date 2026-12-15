/**
 * Auth i18n: the sign-in, forgot-password and reset-password pages and the
 * reset email, bundled as the i18next namespace `auth` (English is the source,
 * Dutch must match key for key). Bundled so the auth pages follow the user's
 * language on self-hosted instances without a published catalog.
 */
import { en } from './en';
import { nl } from './nl';

export const AUTH_NS = 'auth';
export const AUTH_LANGS = ['en', 'nl'] as const;
export type AuthLang = (typeof AUTH_LANGS)[number];

export const authCopy: Record<AuthLang, typeof en | typeof nl> = { en, nl };

/** `resources` for i18next: `{ en: { auth }, nl: { auth } }`. */
export const authResources = {
  en: { [AUTH_NS]: en },
  nl: { [AUTH_NS]: nl },
};

export function isAuthLang(value: unknown): value is AuthLang {
  return typeof value === 'string' && (AUTH_LANGS as readonly string[]).includes(value);
}

/** Look up a dotted key in the auth copy for `lng`, falling back to English. */
export function authText(lng: AuthLang, key: string): string {
  const get = (obj: unknown): unknown =>
    key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
  const v = get(authCopy[lng]);
  if (typeof v === 'string') return v;
  const fallback = get(en);
  return typeof fallback === 'string' ? fallback : key;
}

/**
 * Language for a server response or email, in order:
 * 1. the user's stored locale (User.locale, set by the language switcher while signed in),
 * 2. the `lexisync.lng` cookie set by the language switcher,
 * 3. the best supported language in `Accept-Language`,
 * 4. English.
 */
export function resolveAuthLang(opts: {
  userLocale?: string | null;
  stored?: string | null;
  acceptLanguage?: string | null;
}): AuthLang {
  const user = (opts.userLocale || '').toLowerCase().split('-')[0];
  if (isAuthLang(user)) return user;
  const stored = (opts.stored || '').toLowerCase().split('-')[0];
  if (isAuthLang(stored)) return stored;
  const ranges = (opts.acceptLanguage || '')
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.slice(2)) : 1 };
    })
    .filter((r) => r.tag && Number.isFinite(r.q) && r.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const r of ranges) {
    const base = r.tag.split('-')[0];
    if (isAuthLang(base)) return base;
  }
  return 'en';
}

export const LANG_COOKIE = 'lexisync.lng';

/** The stored language choice: the `lexisync.lng` cookie set by the language switcher. */
export function storedLangCookie(req: Request): string | null {
  const cookies = req.headers.get('cookie') || '';
  for (const part of cookies.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === LANG_COOKIE) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}
