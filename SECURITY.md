# Security

If you discover a security vulnerability in LexiSync, please report it
privately rather than opening a public GitHub issue.

## Reporting

Email: **security@lexisync.app**

Include:

- A clear description of the issue and impact
- Steps to reproduce (proof-of-concept preferred)
- Affected versions / commits
- Your name / handle for the security advisory credits (optional)

You can expect an acknowledgement within 72 hours. Please give us a
reasonable window to investigate and ship a fix before public disclosure.

## Scope

In scope:

- LexiSync SaaS app (this repo's `/` and `/app`)
- `packages/lexisync` (npm CLI)
- `packages/lexisync-react`

Out of scope:

- Third-party integrations you configure yourself (S3/Vercel Blob storage, OAuth providers, AI providers)
- Vulnerabilities in dependencies — please report upstream, then let us know
  so we can bump

## Supported versions

| Version                           | Supported            |
| --------------------------------- | -------------------- |
| latest `main` branch              | ✅                   |
| published `lexisync@x.y.z` on npm | ✅ for current major |
| anything older                    | ❌ best-effort only  |

## Hall of fame

Researchers who report a valid issue get credited in the next release notes
(unless you prefer to stay anonymous).
