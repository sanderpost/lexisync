# Roles and permissions (P2-02)

Every member of an organization has one role. Translators and reviewers also have a list of
languages and work only in those languages. All other roles work in every language.

| Role | In short |
| --- | --- |
| owner | Everything, including deleting the organization. An organization always has at least one owner. |
| admin | Everything except deleting the organization. Cannot invite, change or remove owners. |
| manager | Runs the projects: settings, languages, glossary, quality, webhooks, keys, publishing, translating and reviewing in every language. |
| developer | Works with keys and source texts, imports and syncs, publishes, creates API keys; translates in every language. |
| translator | Edits translations in the languages assigned to them. |
| reviewer | Approves or rejects translations in the languages assigned to them. |
| viewer | Read only. |

The old role "member" (before P2-02) counts as manager. Migration 20261215120000_member_role_to_manager rewrites stored "member" rows to "manager"; the code still reads a stray "member" as manager.

## Matrix

| Action | owner | admin | manager | developer | translator | reviewer | viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| read | yes | yes | yes | yes | yes | yes | yes |
| comment | yes | yes | yes | yes | yes | yes |  |
| translate | yes | yes | yes | yes | yes |  |  |
| review | yes | yes | yes |  |  | yes |  |
| keys.write | yes | yes | yes | yes |  |  |  |
| publish | yes | yes | yes | yes |  |  |  |
| project.manage | yes | yes | yes |  |  |  |  |
| tasks.manage | yes | yes | yes |  |  |  |  |
| apikeys.manage | yes | yes | yes | yes |  |  |  |
| members.manage | yes | yes |  |  |  |  |  |
| org.manage | yes | yes |  |  |  |  |  |
| org.delete | yes |  |  |  |  |  |  |

- **read**: Read projects, keys, translations, status and exports.
- **comment**: Write comments.
- **translate**: Edit translation values (translator: assigned languages only).
- **review**: Approve or reject translations (reviewer: assigned languages only).
- **keys.write**: Create, edit and delete keys, namespaces and source text; import and sync.
- **publish**: Publish versions.
- **project.manage**: Create and delete projects; project settings, languages, glossary, quality, webhooks.
- **tasks.manage**: Create and assign tasks (a set of keys in one language, to translate or to review, with a deadline), see every task, and close any task. The assignee can see and close their own task without this. An assignee must be allowed to do that work in that language.
- **apikeys.manage**: Create API credentials, and rotate or revoke credentials you created. Owners and admins (org.manage) also rotate and revoke credentials created by someone else, credentials with no creator, and the organization secret and public key.
- **members.manage**: Invite, change and remove members.
- **org.manage**: Organization name and organization-wide settings.
- **org.delete**: Delete the organization.

## API credentials

An API credential never does more than the member who created it. Its scopes are capped
by that member's role: for example a key made by a translator can never publish or write
source texts, and it translates only in the languages of a translator. The role counts as it is at the
moment of the call, so demoting a member narrows their keys at once, and a creator who has left (or has
an unknown role) leaves the key without scopes. The organization's legacy secret key and credentials
without a creator are limited by their scopes only. An API key can read, translate (in the languages of its
creator), write source texts, publish, and with the source:write scope manage projects (languages, webhooks)
and, when the creator may, tasks. With translation:write it can review when its creator may, and the
assignee's own key can close a task assigned to its creator when that key may do the work. A key sees
every task when its creator has tasks.manage, and otherwise only tasks assigned to its creator. A key
with no user (the public key) sees no tasks. Organization settings, API credentials and members
are not available to keys. A key made by a reviewer can only read: reviewing through the API needs the
translation:write scope, which a reviewer cannot hand out.

## Where it is enforced

Every dashboard route checks the role of the signed-in member: 403 "Forbidden" when the role may not do it. Reading is open to every member; writing translations and reviewing check the language (a translator or reviewer working in a language that is not assigned gets 403, in bulk calls such pairs are skipped); jobs that touch every language are for the other roles only. Routes that also take an API key (catalog, history, publish, insights) apply the key rules below.

- API: /api/v1, /api/translations, /api/sync, /api/catalog, /api/publish and the MCP tools check the scope of the key and the role and languages of its creator (tests: app/api/v1/api-roles.test.ts, lib/api-key-creator-cap.test.ts). Translating checks the language; making keys needs keys.write; jobs and bulk calls without a language are for the unrestricted roles. Creating a task needs tasks.manage and source:write. Listing tasks needs read: a creator with tasks.manage sees every task, anyone else only tasks assigned to the creator. Closing any task needs tasks.manage and source:write; the assignee's key can close their own task when that key may do the work.
- Settings: project settings, languages, glossary, quality settings and webhooks need project.manage; the organization name and rotating the organization keys need org.manage; deleting the organization needs org.delete. Settings > API keys (`/settings/api-keys`) lists keys for every member (read) and flags keys with no creator. Viewers, reviewers and translators see the list and no management actions.
- Creating an API credential needs apikeys.manage, and the scopes are capped by the member's role. Rotating or revoking a credential you created also needs apikeys.manage. Rotating or revoking a credential created by someone else, a credential with no creator, or the organization secret and public key needs org.manage (owner and admin).
- Editor: languages a member may not edit are shown read-only in the grid (badge, aria-readonly, no editor, no review shortcut). This is a convenience only; the routes above stay the real check (lib/editor-v2/access.ts, components/editor/language-grid-readonly.test.tsx).
- A role test (app/api/roles-matrix.test.ts) calls every guarded route as every role and compares with the matrix above.

## Not included yet

Per-project role overrides are not part of P2-02: roles apply to the whole organization.
