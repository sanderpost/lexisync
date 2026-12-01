## What & why

<!-- What does this change and why? Link issues: Fixes #123 -->

## How to test

<!-- Steps a reviewer can follow -->

## Checklist

- [ ] `npx tsc --noEmit`, `npm run format:check` and `npx vitest run --coverage` pass
- [ ] Database changes come with a Prisma migration (`npx prisma migrate dev --name …`)
- [ ] New env vars are documented in `.env.docker.example` (and `.env.example`)
- [ ] User-facing changes have a `CHANGELOG.md` entry under `[Unreleased]`
- [ ] No secrets, credentials or personal data in code, tests or screenshots
