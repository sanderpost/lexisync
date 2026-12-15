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
- **apikeys.manage**: Create and revoke API credentials.
- **members.manage**: Invite, change and remove members.
- **org.manage**: Organization name and organization-wide settings.
- **org.delete**: Delete the organization.

## API credentials

An API credential never does more than the member who created it. Its scopes are capped
by that member's role: for example a key made by a translator can never publish or write
source texts. The organization's legacy secret key counts as owner.

## Not included yet

Per-project role overrides are not part of P2-02: roles apply to the whole organization.

Backlog (not in 2.0): the settings UI should flag API keys with no creator (organization keys and
credentials from before 2.0, which stay limited by their scopes only) and suggest rotating them.
Per-project role overrides also stay on the backlog.
