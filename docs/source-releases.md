# Source Releases and OTAP

Source Releases let one LexiSync project serve several app releases at the same time, for
example `2.14.0` in production while `2.15.0` is on Test/Acc, without changes for the newer
release leaking into the older one.

## Source version vs CDN publish revision

- A **source release** (`SourceRelease`) is a named app/source version such as `2.14.0`. It has
  its own **key manifest** (which keys belong to it) and a status: `open`, `frozen` or
  `archived`. The name is also the CDN version tag: `GET /cdn/:projectId/2.14.0/:lng/:ns`.
- A **publish revision** (`PublicationManifest`) is one snapshot written by a publish. Publishing
  the same release again creates a new manifest for the same tag (for example after a hotfix).
- Tags that are not registered as a source release (for example `production`) keep the old
  behavior: publishing snapshots the whole working copy.

| Status | Key manifest | Published values |
| ------ | ------------ | ---------------- |
| `open` | Can grow (push with `release`, add keys) | Publishable working copy, limited to the manifest |
| `frozen` | Fixed | The release's `SourceReleasePin` values only |
| `archived` | Fixed | Publish and preview return an error (409 / 404) |

## 1. Register a release from CI/CD

Register the release when you cut the app release branch or tag. Creating a release is
idempotent on its name.

```bash
# CLI
lexisync release create 2.15.0 -p "$PROJECT_ID"            # optionally --from 2.14.0, --no-freeze-previous, --keys-from ./locales
lexisync release list -p "$PROJECT_ID"
lexisync release freeze 2.14.0 -p "$PROJECT_ID"
```

```http
POST /api/v1/projects/:projectId/releases
{ "name": "2.15.0", "basedOn": "2.14.0", "freezePrevious": true }

GET  /api/v1/projects/:projectId/releases
GET  /api/v1/projects/:projectId/releases/:name
POST /api/v1/projects/:projectId/releases/:name/freeze
POST /api/v1/projects/:projectId/releases/:name/keys
PUT  /api/v1/projects/:projectId/releases/:name/pins
```

MCP tools (HTTP endpoint `/api/mcp`): `create_release` (`projectId`, `name`, optional
`basedOn`, `keys`, `freezePrevious`), `list_releases` (`projectId`) and `freeze_release`
(`projectId`, `name`).

- The manifest is seeded from all project keys, from the `basedOn` release, or from explicit `keys`.
- **Auto-freeze:** by default (`freezePrevious: true`) registering a new release freezes the most
  recent open release. Freezing pins that release's values: from its latest published manifest,
  or from the working copy if it was never published. After that, edits to the working copy no
  longer change the frozen release.
- Release names follow the CDN tag rules; `latest`, `current`, `immutable`, `variants` and
  `preview` are reserved.

## 2. Push keys to an open release

Keys pushed without a release are only added to the working copy. Pass `release` to also add
them to an open release **and every newer open release**. Frozen and archived releases are never
changed by a push.

- API: `release` in the body (or `?release=`) on `POST /api/v1/projects/:projectId/keys`,
  `PUT /api/v1/projects/:projectId/translations`, `POST /api/v1/projects/:projectId/missing`,
  `POST /api/sync` and `POST /api/translations`.
- CLI: `lexisync sync --release 2.15.0`.
- i18next backend (`saveMissing`): `backend.release` (alias `backend.saveMissingRelease`),
  independent of `version`; `lexisync-react` forwards it.
- MCP: optional `release` argument on `set_translation`.

Errors: unknown release `404`, frozen or archived release `409` (`release_not_open`), invalid
name `400`. The release is checked before anything is written.

## 3. Preview unpublished keys on Dev/Test

```
GET /cdn/:projectId/:release/preview/:lng/:ns
GET /cdn/:projectId/:release/preview/languages
```

The preview returns the **working copy** limited to the release's key manifest, so testers see
new keys and changed values before anything is published. It works for open and frozen
releases; unknown or archived releases return `404`. Headers match `latest` (short cache, CORS `*`).

SDK: set `preview: true` in the `lexisync` i18next backend options (or `LexiSyncConfig.preview`
in `lexisync-react`) together with `version: '2.15.0'`. It is ignored for `version: 'latest'`.

## 4. Publish

`lexisync publish -v 2.15.0`, `POST /api/publish` or `POST /api/v1/projects/:projectId/versions`
with `{ "version": "2.15.0" }`. For a registered release only the keys in its manifest are
published: an open release publishes the working copy, a frozen release publishes its pins.

## 5. Hotfix a frozen Prod release

```http
PUT /api/v1/projects/:projectId/releases/2.14.0/pins
{ "key": { "namespace": "common", "identifier": "checkout.title" }, "languageCode": "en", "value": "Fixed title" }
```

Then publish `2.14.0` again. The hotfix only changes the pin of `2.14.0`; the working copy and
newer releases such as `2.15.0` are untouched. Pins can only be set on frozen releases (`409`
otherwise) and only for keys in that release's manifest (`404`).

## Example: 2.14.0 Prod, 2.15.0 Test

1. Register and publish `2.14.0`.
2. Register `2.15.0` → `2.14.0` is frozen automatically.
3. Push new or changed keys with `release: "2.15.0"`; Test reads `/cdn/:id/2.15.0/preview/...`.
4. Publish `2.15.0`. `/cdn/:id/2.14.0/...` still serves the pinned `2.14.0` values.
5. Hotfix `2.14.0` with a pin and republish `2.14.0`; `2.15.0` is unchanged.

The end-to-end test `e2e/tests/source-releases-otap.spec.ts` runs this scenario in CI.
