import type { ApiScope } from '@/lib/auth';

export type AuthScope = ApiScope | 'write';

/** Pure authorization policy shared by API authentication and unit tests. */
export function scopeAllows(need: AuthScope, scopes: readonly ApiScope[], legacy = false): boolean {
  if (legacy) return true;
  const has = (scope: ApiScope) => scopes.includes(scope);
  const anyWrite = has('source:write') || has('translation:write') || has('publish');
  if (need === 'read') return has('read') || anyWrite;
  if (need === 'write') return anyWrite;
  return has(need);
}
