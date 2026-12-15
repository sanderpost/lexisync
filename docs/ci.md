# Translations in CI

The GitHub Action and the GitLab template run the `lexisync` CLI. They do not
reimplement sync, pull or publish. The API key comes from CI secrets, is masked,
and is not printed.

`cli-version` defaults to `workspace`: the CLI shipped with that commit of this
repository. Set a version such as `1.1.0` to install that release from npm.

JSON catalogs use the format id `json-nested` (or `json-flat`). A path
`locales/{lng}.json` reads or writes one file per language. Leave language
empty so every language is included. `csv`, `xlsx` and `xcstrings` are one
file for every language, so they do not use `{lng}`.

## GitHub Actions

Pin the action to a commit. The workflow needs `contents: write` and
`pull-requests: write` only when `create-pr` is true. Nothing is force-pushed.

```yaml
name: Translations
on:
  workflow_dispatch:
  schedule:
    - cron: '17 4 * * *'

permissions:
  contents: write
  pull-requests: write

jobs:
  pull:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: sanderpost/lexisync@<commit>
        with:
          command: pull
          format: json-nested
          path: locales/{lng}.json
          api-url: ${{ secrets.LEXISYNC_API_URL }}
          api-key: ${{ secrets.LEXISYNC_API_KEY }}
          project: ${{ vars.LEXISYNC_PROJECT }}
          cli-version: workspace
          create-pr: true
```

| Input | Required | Meaning |
| --- | --- | --- |
| `command` | yes | `sync`, `pull` or `publish` |
| `format` | no | Passed through to the CLI (`json-nested`, `po`, `yaml`, …) |
| `path` | for sync and pull | Relative `{lng}` pattern or one file |
| `api-url` | yes | Server URL, with no username or password in it |
| `api-key` | yes | `sk_…` from secrets |
| `project` | yes | Project id |
| `language` | no | Limits `{lng}` to that language |
| `namespace` | no | Pull namespace. The CLI uses `common` when this is empty |
| `version` | no | Catalog version for pull, or the name `publish` freezes |
| `cli-version` | no | `workspace` (default) or an npm version |
| `create-pr` | no | After `pull`, commit the files and open a pull request |

`sync` uploads `path`. `publish` freezes a version (`version` defaults to
`production` in the CLI). `create-pr` only commits files written by `pull`.

Inside this repository the action is `uses: ./`.

## GitLab CI

Include the template from a checkout of this repository. Mark
`LEXISYNC_API_KEY` as a masked CI/CD variable. Project variables override the
defaults (`pull`, `json-nested`, `locales/{lng}.json`, `workspace`). The job
stays skipped until the URL, the key and the project id are set.

```yaml
include:
  - local: ci/gitlab/lexisync.gitlab-ci.yml
```

| Variable | Meaning |
| --- | --- |
| `LEXISYNC_API_URL` | Server URL |
| `LEXISYNC_API_KEY` | `sk_…` (masked) |
| `LEXISYNC_PROJECT` | Project id |
| `LEXISYNC_COMMAND` | `sync`, `pull` or `publish` |
| `LEXISYNC_FORMAT` | CLI format id |
| `LEXISYNC_PATH` | `{lng}` pattern or one file |
| `LEXISYNC_LANGUAGE` | Optional language |
| `LEXISYNC_NAMESPACE` | Optional pull namespace |
| `LEXISYNC_VERSION` | Pull catalog version, or the publish name |
| `LEXISYNC_CLI_VERSION` | `workspace` or an npm version |

The template runs `node packages/github-action/run.js`, the same runner as the
GitHub Action. Opening a pull request is the GitHub input `create-pr`.
