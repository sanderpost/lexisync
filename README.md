# LexiSync

Developer-first translation management: projects, namespaces, keys, REST API, CLI sync, Stripe subscriptions, and a 5-step onboarding portal.

## Local development

```bash
cp .env.example .env
npm install
npx prisma db push
npm run dev
```

## Vercel deploy

Set env vars from `.env.example`, connect Postgres, configure Stripe webhook + portal, then `npx vercel --prod`.

See `/docs` on the running app for API reference.