# Security

If you discover a security vulnerability in LexiSync, please report it
privately rather than opening a public GitHub issue.

## Reporting

Use GitHub **private vulnerability reporting**:
<https://github.com/sanderpost/lexisync/security/advisories/new>
(repository → *Security* → *Report a vulnerability*).

Include:

- A clear description of the issue and impact
- Steps to reproduce (proof-of-concept preferred)
- Affected versions / commits
- Your name / handle for the security advisory credits (optional)

You can expect an acknowledgement within 72 hours. Please give us a
reasonable window to investigate and ship a fix before public disclosure.

## Scope

In scope:

- The LexiSync app in this repository (self-hosted), incl. the Docker image
  `ghcr.io/sanderpost/lexisync`
- `packages/lexisync` (npm CLI + i18next backend)
- `packages/lexisync-react`
- `packages/lexisync-mcp`

Out of scope:

- Third-party integrations you configure yourself (S3/Vercel Blob storage, OAuth providers, AI providers)
- Vulnerabilities in dependencies — please report upstream, then let us know
  so we can bump

## Supported versions

| Version                                         | Supported            |
| ----------------------------------------------- | -------------------- |
| latest release (`vX.Y.Z` image) and `main`      | ✅                   |
| npm packages (`lexisync*`)                      | ✅ for current major |
| anything older                                  | ❌ best-effort only  |

Self-hosters are responsible for their own deployment (TLS, database, secrets, OS updates);
upgrade to the latest release to receive fixes.

## Hall of fame

Researchers who report a valid issue get credited in the next release notes
(unless you prefer to stay anonymous).
