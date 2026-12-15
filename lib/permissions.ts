/**
 * P2-02: roles and what they may do.
 *
 * Roles (Membership.role): owner, admin, manager, developer, translator, reviewer, viewer.
 * Translators and reviewers work in the languages assigned to them (Membership.languages);
 * for every other role the language list is ignored (they work in all languages).
 * The legacy role 'member' (before P2-02) counts as 'manager': it had the rights the manager has.
 *
 * Every route handler, /api/v1 and MCP call asks can() for an action; docs/roles-and-permissions.md
 * shows the same matrix, and lib/permissions.test.ts pins every role x action pair.
 */
export const ROLES = [
  'owner',
  'admin',
  'manager',
  'developer',
  'translator',
  'reviewer',
  'viewer',
] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  /** Read projects, keys, translations, status, exports. */
  'read',
  /** Write and moderate comments. */
  'comment',
  /** Edit translation values (languages scoped for translators). */
  'translate',
  /** Approve or reject translations (languages scoped for reviewers). */
  'review',
  /** Create, edit and delete keys, namespaces, source text, screenshots; import and sync. */
  'keys.write',
  /** Publish versions (CDN catalogs). */
  'publish',
  /** Create and delete projects; project settings, languages, glossary, quality, webhooks. */
  'project.manage',
  /** Create and assign tasks, see every task, and close any task. */
  'tasks.manage',
  /** Create API credentials (never more than the creator may do) and rotate or revoke ones you created. */
  'apikeys.manage',
  /** Invite, change and remove members. */
  'members.manage',
  /** Organization name and the organization-wide API keys. */
  'org.manage',
  /** Delete the organization. */
  'org.delete',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Roles that work only in the languages assigned to them. */
export const LANGUAGE_SCOPED_ROLES: readonly Role[] = ['translator', 'reviewer'];

const ALL = [...ACTIONS] as Action[];
const MATRIX: Record<Role, readonly Action[]> = {
  owner: ALL,
  admin: ALL.filter((a) => a !== 'org.delete'),
  manager: [
    'read',
    'comment',
    'translate',
    'review',
    'keys.write',
    'publish',
    'project.manage',
    'tasks.manage',
    'apikeys.manage',
  ],
  developer: ['read', 'comment', 'translate', 'keys.write', 'publish', 'apikeys.manage'],
  translator: ['read', 'comment', 'translate'],
  reviewer: ['read', 'comment', 'review'],
  viewer: ['read'],
};

/** The role a stored value stands for: 'member' (pre P2-02) is a manager; unknown values have no rights. */
export function normalizeRole(value: string | null | undefined): Role | null {
  if (value === 'member') return 'manager';
  return (ROLES as readonly string[]).includes(value ?? '') ? (value as Role) : null;
}

export function isLanguageScoped(role: Role | null): boolean {
  return role !== null && LANGUAGE_SCOPED_ROLES.includes(role);
}

/** Who is acting: a member of the organization, or the member who created an API credential. */
export type Principal = {
  role: Role | null;
  /** Assigned languages (translator, reviewer); ignored for other roles. */
  languages?: readonly string[] | null;
};

export function principalFrom(
  role: string | null | undefined,
  languages?: readonly string[] | null,
): Principal {
  return { role: normalizeRole(role), languages: languages ?? [] };
}

const sameLang = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * May this principal do `action`? For translate and review by a language-scoped role a language is
 * needed: without one the question is "in any language at all".
 */
export function can(p: Principal, action: Action, language?: string): boolean {
  if (!p.role || !MATRIX[p.role].includes(action)) return false;
  if (!isLanguageScoped(p.role) || (action !== 'translate' && action !== 'review')) return true;
  const assigned = p.languages ?? [];
  if (language === undefined) return assigned.length > 0;
  return assigned.some((l) => sameLang(l, language));
}

/** Of `all`, the languages in which this principal may do `action` (translate | review). */
export function allowedLanguages(
  p: Principal,
  action: 'translate' | 'review',
  all: readonly string[],
): string[] {
  return all.filter((l) => can(p, action, l));
}

/** Language codes as typed by a person: trimmed, valid, unique (case-insensitive), at most 200. */
export function normalizeLanguageList(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 200) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string') return null;
    const code = v.trim();
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code)) return null;
    if (!out.some((o) => sameLang(o, code))) out.push(code);
  }
  return out;
}

/** The API scopes a principal may hold: a credential never gets more rights than its creator. */
export function scopesAllowedFor(p: Principal): string[] {
  const scopes: string[] = [];
  if (can(p, 'read')) scopes.push('read', 'mcp');
  if (can(p, 'keys.write')) scopes.push('source:write');
  if (can(p, 'translate')) scopes.push('translation:write');
  if (can(p, 'publish')) scopes.push('publish');
  return scopes;
}

/** Rows for the documentation table: which roles may do each action. */
export function matrixRows(): { action: Action; roles: Role[] }[] {
  return ACTIONS.map((action) => ({
    action,
    roles: ROLES.filter((r) => MATRIX[r].includes(action)),
  }));
}
