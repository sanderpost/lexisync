# LexiSync

Developer-first translation management: projects, namespaces, keys, REST API, Stripe subscriptions, and a 5-step onboarding portal.

## npm package (`lexisync`)

Publishable workspace at `packages/lexisync`:

- **CLI:** `npx lexisync sync`, `pull`, `init`
- **i18next backend:** `import LexiSyncBackend from 'lexisync'`

```bash
cd packages/lexisync && npm pack   # dry-run tarball
npm run publish:lexisync         # from repo root (npm login required)
```

## Local development (web app)

```bash
cp .env.example .env
npm install
npx prisma db push
npm run dev
```

## Vercel deploy

Set env vars from `.env.example`, connect Postgres, configure Stripe webhook + portal, then `npx vercel --prod`.

See `/docs` on the running app for API reference.