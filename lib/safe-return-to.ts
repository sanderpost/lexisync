/**
 * Where to send a user after login: only a same-origin relative path is allowed.
 *
 * Rejected (fallback is used): absolute URLs and any scheme (https:, javascript:, data:), a
 * protocol-relative start ("//host"), backslashes ("/\host" is "//host" in browsers), control
 * characters (browsers drop tab/newline, so "/\t/host" is "//host"), and anything that does
 * not start with a single "/".
 */
export const DEFAULT_RETURN_TO = '/dashboard';

export function safeReturnTo(value: unknown, fallback: string = DEFAULT_RETURN_TO): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return fallback;
  if (value[0] !== '/') return fallback;
  if (value[1] === '/' || value[1] === '\\') return fallback;
  // Backslashes, control characters (incl. tab, CR, LF) and DEL anywhere.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}
