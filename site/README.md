# LexiSync documentation site

Static docs for LexiSync, built with [Astro Starlight](https://starlight.astro.build/).
This directory is **not** part of the npm workspaces monorepo — it has its own
`package.json` and lockfile.

## Develop

Requires **Node.js 22+**.

```bash
cd site
npm ci
npm run dev
```

## Build

```bash
npm run build
npm run check    # content lint + internal link check on dist/
```

Content lives in `src/content/docs/`. Sidebar and site metadata are in
`astro.config.mjs`. Redirects and security headers are in `vercel.json`.
