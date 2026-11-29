# API Keys Per-Project + CLI OAuth Auth Plan

## Goals
1. Multiple API keys per project, manageable in dashboard (table, create, delete, configurable expiration).
2. CLI auth flow: `npx lexisync auth <url>` opens browser OAuth; after login page closes, CLI is authenticated and token managed.

## DB changes
- ApiCredential: add optional `projectId String?` + relation Project?; add `expiresAt DateTime?`.
- Migrate via db push (local).

## Backend
- Extend org/keys and/or new project-scoped keys endpoint (`/api/projects/[projectId]/keys`) for list/create/delete.
- Create key with name, scopes, expiration (days or date). Return secret once.
- Revoke (delete) by id.
- Enforce expiration in auth checks (reject expired).
- Add CLI auth endpoints: `/api/cli/authorize` (start OAuth, redirect back with code/token) and `/api/cli/token` (exchange code for api key) or device-code flow.

## UI (UX)
- Project settings → API Keys section: table (name, scopes, preview, created, expires, last used), create dialog (name, scopes, expiration picker), delete action, copy-on-create.

## CLI
- Add `auth <url>` command: starts local callback server, opens browser to authorize URL, receives token, stores in config. Manage token storage (existing config store).
- Update other commands to use stored token (already do via apiKey).

## Slices
1. DB schema + migration
2. Backend project keys CRUD + expiration enforcement
3. CLI auth endpoints + device/code flow
4. UI table + management
5. CLI auth command
6. QA + tests + build
Execute sequentially, one bot at a time.
