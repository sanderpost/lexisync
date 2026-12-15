/**
 * Content Security Policy and HSTS (P1-08). Pure helpers; proxy.ts applies them per request.
 *
 * script-src: a per-request nonce plus 'strict-dynamic'. Next.js puts the nonce on its own
 * inline and chunk scripts when the request carries the policy (see proxy.ts); scripts those
 * load are trusted through 'strict-dynamic'. There is no 'unsafe-inline' for scripts.
 * style-src keeps 'unsafe-inline': React style attributes and CodeMirror inject styles,
 * and a nonce cannot cover style attributes.
 */

/** A fresh nonce: 16 random bytes, base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** The origin of an http(s) URL, or null when the value is empty or not such a URL. */
export function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

export type CspOptions = {
  nonce: string;
  /** next dev needs eval (React refresh) and a websocket (HMR). */
  dev?: boolean;
  /**
   * Extra origins the browser may fetch from. The app itself reads translations from the
   * CDN URL and the API from the app URL, which can be other origins than the page.
   */
  connectOrigins?: Array<string | null | undefined>;
};

export function buildCsp({ nonce, dev = false, connectOrigins = [] }: CspOptions): string {
  const connect = new Set<string>(["'self'"]);
  for (const o of connectOrigins) if (o) connect.add(o);
  if (dev) connect.add('ws:');
  return [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "' 'strict-dynamic'" + (dev ? " 'unsafe-eval'" : ''),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    'connect-src ' + [...connect].join(' '),
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "form-action 'self'",
    "base-uri 'self'",
  ].join('; ');
}

export const HSTS_VALUE = 'max-age=31536000; includeSubDomains; preload';

/** True when the request reached the app over https (directly or through a TLS-terminating proxy). */
export function isHttps(forwardedProto: string | null, protocol: string): boolean {
  const first = (forwardedProto || '').split(',')[0].trim().toLowerCase();
  return first ? first === 'https' : protocol === 'https:';
}
