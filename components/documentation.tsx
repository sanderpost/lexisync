import Link from 'next/link';
import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';
import { PLANS } from '@/lib/plans';

const SECTIONS_BASE = [
  { id: 'overview', label: 'Overview' },
  { id: 'login', label: 'Social login' },
  { id: 'concepts', label: 'Concepts' },
  { id: 'workflow', label: 'Locize-style workflow' },
  { id: 'api-v1', label: 'API v1 (AI-first)' },
  { id: 'quick-start', label: 'Quick start' },
  { id: 'cli', label: 'CLI (npm)' },
  { id: 'i18next', label: 'i18next backend' },
  { id: 'react', label: 'React (lexisync-react)' },
  { id: 'cdn', label: 'CDN & versions' },
  { id: 'api', label: 'Legacy REST' },
  { id: 'json-format', label: 'JSON & namespaces' },
  { id: 'runtime', label: 'Runtime fetch' },
  { id: 'plans', label: 'Plans & limits' },
  { id: 'billing', label: 'Billing' },
  { id: 'self-host', label: 'Self-host' },
  { id: 'errors', label: 'Errors' },
] as const;

function Code({ children }: { children: string }) {
  return (
    <pre className="bg-slate-900 text-slate-100 text-sm p-4 rounded-xl overflow-x-auto border border-slate-800 leading-relaxed">
      <code>{children.trim()}</code>
    </pre>
  );
}

function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-2xl font-bold text-slate-900 mt-14 mb-4 scroll-mt-24 first:mt-0">
      {children}
    </h2>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <h3 className="text-lg font-semibold text-slate-800 mt-8 mb-3">{children}</h3>;
}

function P({ children }: { children: ReactNode }) {
  return <p className="text-slate-600 leading-relaxed mb-4">{children}</p>;
}

function Ul({ children }: { children: ReactNode }) {
  return <ul className="list-disc pl-5 text-slate-600 space-y-2 mb-4">{children}</ul>;
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto mb-6 rounded-xl border border-slate-200">
      <table className="w-full text-sm text-left">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 font-semibold border-b border-slate-200">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-slate-600">
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-100 last:border-0">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Documentation() {
  const apiBase = 'https://lexisync-six.vercel.app';
  const pricing = isPricingEnabled();
  const free = PLANS.free;
  const SECTIONS = SECTIONS_BASE.filter((s) => pricing || s.id !== 'billing');

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
            <span className="w-8 h-8 rounded-lg bg-sky-500 text-white text-xs flex items-center justify-center">
              LX
            </span>
            LexiSync
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            {pricing && (
              <Link href="/pricing" className="text-slate-600 hover:text-sky-600">
                Pricing
              </Link>
            )}
            <Link href="/login?returnTo=/onboarding/1" className="text-sky-600 font-medium">
              Get started
            </Link>
            <Link
              href="/dashboard"
              className="bg-slate-900 text-white px-3 py-1.5 rounded-lg hover:bg-slate-800"
            >
              Dashboard
            </Link>
          </nav>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-10 flex gap-10">
        <aside className="hidden lg:block w-52 shrink-0">
          <nav className="sticky top-24 text-sm space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-3">On this page</p>
            {SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="block py-1.5 text-slate-600 hover:text-sky-600 border-l-2 border-transparent hover:border-sky-400 pl-3 -ml-px"
              >
                {s.label}
              </a>
            ))}
          </nav>
        </aside>

        <article className="flex-1 min-w-0 max-w-3xl pb-20">
          <p className="text-sky-600 font-medium text-sm mb-2">Documentation</p>
          <h1 className="text-4xl font-bold text-slate-900 mb-4 tracking-tight">LexiSync developer guide</h1>
          <P>
            LexiSync is a translation management service (TMS): store keys per project and namespace, push locale
            files from CI or your laptop, and fetch strings at build or runtime. This guide covers onboarding, the CLI,
            REST API, and billing.
          </P>

          <H2 id="overview">Overview</H2>
          <P>Typical workflow:</P>
          <Ul>
            <li>
              <Link href="/login" className="text-sky-600 underline">
                Sign in
              </Link>{' '}
              with Google, GitHub, or Microsoft, then finish the{' '}
              <Link href="/login?returnTo=/onboarding/1" className="text-sky-600 underline">
                5-step onboarding
              </Link>
              .
            </li>
            <li>Copy your <strong>secret API key</strong> (<code className="text-sm bg-slate-200 px-1 rounded">sk_…</code>).</li>
            <li>
              <code className="text-sm bg-slate-200 px-1 rounded">lexisync sync</code> uploads nested JSON locale files.
            </li>
            <li>
              Your app calls <code className="text-sm bg-slate-200 px-1 rounded">GET /api/translations</code> (or uses synced
              files in the repo).
            </li>
          </Ul>

          <H2 id="login">Social login</H2>
          <P>
            Dashboard access uses OAuth —{' '}
            <Link href="/login" className="text-sky-600 underline">
              Sign in
            </Link>{' '}
            with <strong>Google</strong>, <strong>GitHub</strong>, or <strong>Microsoft</strong>. API calls still use{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">sk_</code> /{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">pub_</code> keys (Settings → API keys).
          </P>
          <Table
            headers={['Env var', 'Where to create']}
            rows={[
              ['GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET', 'Google Cloud Console → OAuth 2.0 Web client'],
              ['GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET', 'GitHub → Settings → Developer settings → OAuth Apps'],
              [
                'MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET',
                'Azure App registration (Web redirect). Optional MICROSOFT_TENANT_ID (default common)',
              ],
            ]}
          />
          <P>
            Callback URL pattern (add all three providers you enable):
          </P>
          <Code>{`https://YOUR_DOMAIN/api/auth/callback/google
https://YOUR_DOMAIN/api/auth/callback/github
https://YOUR_DOMAIN/api/auth/callback/microsoft`}</Code>
          <P>
            Unset providers are hidden on the login page. After first login we create a personal workspace and send you
            through onboarding if needed.
          </P>

          <H2 id="concepts">Concepts</H2>
          <Table
            headers={['Entity', 'Description']}
            rows={[
              ['Organization', 'Billing tenant. Owns API keys, plan, and Stripe customer.'],
              ['Project', 'One app or product (e.g. "Marketing site", "Mobile app").'],
              ['Namespace', 'Group of keys (e.g. common, auth, errors). Created automatically on sync.'],
              ['Key', 'Stable identifier (e.g. welcome.title) within a namespace.'],
              ['Translation', 'Localized string for a key + language code (en, nl, de, …).'],
            ]}
          />

          <H2 id="quick-start">Quick start</H2>
          <ol className="list-decimal pl-5 text-slate-600 space-y-3 mb-6">
            <li>
              <Link href="/login?returnTo=/onboarding/1" className="text-sky-600 underline">
                Start onboarding
              </Link>{' '}
              — name your org, pick a plan, create a project, copy API keys.
            </li>
            <li>
              Install the official npm package (CLI + i18next backend):
            </li>
          </ol>
          <Code>{`npm install lexisync
# or without installing:
npx lexisync --help

export LEXISYNC_API_URL=${apiBase}`}</Code>
          <P>Sync a locale file (use the project ID from the dashboard):</P>
          <Code>{`lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
lexisync publish -p YOUR_PROJECT_ID -v production`}</Code>

          <H2 id="workflow">Locize-style workflow</H2>
          <ol className="list-decimal pl-6 space-y-2 text-slate-700 mb-6">
            <li>
              Create an organization and project in the dashboard → copy <strong>project id</strong> and secret{' '}
              <code className="text-sm bg-slate-200 px-1 rounded">apiKey</code>.
            </li>
            <li>
              Push source strings into the <strong>working copy</strong> (<code className="text-sm bg-slate-200 px-1 rounded">latest</code>) with{' '}
              <code className="text-sm bg-slate-200 px-1 rounded">lexisync sync</code> or enable{' '}
              <code className="text-sm bg-slate-200 px-1 rounded">saveMissing</code> in your app so new keys land automatically.
            </li>
            <li>
              Open <strong>Translate &amp; publish</strong> on the project page — edit any language, grow the catalog.
            </li>
            <li>
              <strong>Publish a version</strong> (e.g. <code className="text-sm bg-slate-200 px-1 rounded">production</code> or{' '}
              <code className="text-sm bg-slate-200 px-1 rounded">1.2.0</code>). That freezes an immutable CDN snapshot.
            </li>
            <li>
              Ship your app pointing at that version (realtime CDN) or <code className="text-sm bg-slate-200 px-1 rounded">lexisync pull -v production</code> into your release artifact.
            </li>
          </ol>

          <H2 id="api-v1">API v1 (AI-first)</H2>
          <P>
            LexiSync is <strong>API-first</strong>: dashboard, CLI, React and LLM agents share one HTTP surface.
            Errors: <code className="text-sm bg-slate-200 px-1 rounded">{`{ "error": { "code": "…", "message": "…" } }`}</code>.
            Auth via <code className="text-sm bg-slate-200 px-1 rounded">x-api-key</code> or Bearer. Secret = write, public = read. CORS on.
          </P>
          <P>
            Discovery: <code className="text-sm bg-slate-200 px-1 rounded">GET {apiBase}/api/v1</code> · OpenAPI:{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">GET {apiBase}/api/v1/openapi.json</code>
          </P>
          <Table
            headers={['Endpoint', 'Purpose']}
            rows={[
              ['GET /api/v1/me', 'Validate key → org + scope'],
              ['GET|POST /api/v1/projects', 'List / create projects'],
              ['GET|PATCH|DELETE /api/v1/projects/{id}', 'Project detail / update / delete'],
              ['GET|POST /api/v1/projects/{id}/languages', 'Supported languages'],
              ['DELETE …/languages/{code}', 'Remove language'],
              ['GET|POST …/namespaces', 'Namespaces'],
              ['GET|DELETE …/namespaces/{ns}', 'Namespace detail / delete'],
              ['GET|POST|DELETE …/keys', 'List/search, bulk create, delete'],
              ['GET|PUT …/translations', 'Read map or bulk upsert'],
              ['POST …/missing', 'saveMissing bulk (AI/runtime)'],
              ['GET …/download', 'Full multi-lang catalog export'],
              ['GET|POST …/versions', 'List / publish versions'],
              ['GET /api/cdn/{id}/{ver}/{lng}/{ns}', 'Public CDN (no auth)'],
            ]}
          />
          <H3>Agent snippet</H3>
          <Code>{`curl ${apiBase}/api/v1
curl -H "x-api-key: $SK" ${apiBase}/api/v1/me
curl -H "x-api-key: $SK" ${apiBase}/api/v1/projects/$PID/languages
curl -H "x-api-key: $SK" \\
  "${apiBase}/api/v1/projects/$PID/download?version=latest&format=nested"
curl -X POST -H "x-api-key: $SK" -H "Content-Type: application/json" \\
  ${apiBase}/api/v1/projects/$PID/missing \\
  -d '{"namespace":"common","languageCode":"en","keys":{"new_cta":"Try now"}}'
curl -X POST -H "x-api-key: $SK" -H "Content-Type: application/json" \\
  ${apiBase}/api/v1/projects/$PID/languages -d '{"code":"nl","name":"Dutch"}'
curl -X POST -H "x-api-key: $SK" -H "Content-Type: application/json" \\
  ${apiBase}/api/v1/projects/$PID/versions -d '{"version":"production"}'`}</Code>

          <H2 id="cli">CLI reference</H2>
          <Table
            headers={['Command', 'Description']}
            rows={[
              ['npx lexisync init -n "Name"', 'Creates a new organization via API and saves keys locally (optional if you used the web onboarding).'],
              ['npx lexisync sync -f <path> -p <projectId> -l <lang>', 'Uploads a JSON file to the working copy (latest).'],
              ['npx lexisync pull -p <id> -n <ns> -l <lang> -v <ver> -o <file>', 'Downloads latest or a published version.'],
              ['npx lexisync publish -p <id> -v production', 'Freezes working copy into a named CDN version.'],
              ['npx lexisync versions -p <id>', 'Lists published versions for a project.'],
            ]}
          />
          <H3>Configuration</H3>
          <P>
            The CLI stores config in <code className="text-sm bg-slate-200 px-1 rounded">~/.lexisync/config.json</code>:{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">apiKey</code>,{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">projectId</code>. Override API host with{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">LEXISYNC_API_URL</code> or{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">-u</code> on <code className="text-sm bg-slate-200 px-1 rounded">init</code>.
          </P>

          <H2 id="api">REST API</H2>
          <P>
            Base URL: <code className="text-sm bg-slate-200 px-1 rounded">{apiBase}</code> (or your self-hosted origin).
            Write endpoints require the secret key in header{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">x-api-key</code>.
          </P>

          <H3>POST /api/sync — batch upload (recommended)</H3>
          <P>Flattens nested JSON and upserts namespaces, keys, and translations in one request.</P>
          <Code>{`POST ${apiBase}/api/sync
Content-Type: application/json
x-api-key: sk_your_secret_key

{
  "projectId": "clx...",
  "languageCode": "en",
  "data": {
    "common": {
      "hello": "Hello",
      "goodbye": "Goodbye"
    },
    "auth": {
      "login": "Log in"
    }
  }
}

# Response
{ "ok": true, "created": 3, "updated": 0, "total": 3 }`}</Code>

          <H3>GET /api/translations — read strings</H3>
          <P>Returns an array of translation records with nested <code className="text-sm bg-slate-200 px-1 rounded">key</code> objects.</P>
          <Code>{`GET ${apiBase}/api/translations?projectId=clx...&namespace=common&language=en`}</Code>

          <H3>POST /api/translations — single key upsert</H3>
          <Code>{`POST ${apiBase}/api/translations
Content-Type: application/json
x-api-key: sk_your_secret_key

{
  "projectId": "clx...",
  "namespace": "common",
  "identifier": "hello",
  "languageCode": "en",
  "value": "Hello"
}`}</Code>

          <H3>POST /api/organizations — create org (CLI / scripts)</H3>
          <P>Sets a session cookie when called from the browser; returns API keys in JSON for programmatic use.</P>
          <Code>{`POST ${apiBase}/api/organizations
Content-Type: application/json

{ "name": "Acme Inc." }`}</Code>

          <H2 id="json-format">JSON & namespaces</H2>
          <P>
            Sync expects a JSON object. Top-level keys whose values are flat string maps become <strong>namespaces</strong>:
          </P>
          <Code>{`{
  "common": { "title": "Home", "cta": "Get started" },
  "errors": { "notFound": "Page not found" }
}`}</Code>
          <P>
            → namespace <code className="text-sm bg-slate-200 px-1 rounded">common</code>, keys{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">title</code>,{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">cta</code>. Deeper nesting is supported; leaf string values
            use the parent path as namespace. A single flat file without grouping uses namespace{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">default</code>.
          </P>

          <H2 id="i18next">i18next backend</H2>
          <P>
            The <code className="text-sm bg-slate-200 px-1 rounded">lexisync</code> package includes an i18next backend plugin (same idea as{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">i18next-locize-backend</code> for Locize): translations load from LexiSync at runtime, and{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">saveMissing</code> can push new keys to your project.
          </P>
          <Code>{`npm install lexisync i18next

// src/i18n.ts
import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next
  .use(LexiSyncBackend)
  .init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['common'],
    defaultNS: 'common',
    backend: {
      projectId: 'YOUR_PROJECT_ID',
      apiKey: 'sk_your_secret_key',
      apiUrl: '${apiBase}',
      version: 'latest', // use 'production' after publish
    },
    saveMissing: true,
    saveMissingTo: 'current',
  });`}</Code>

          <H2 id="react">React (lexisync-react)</H2>
          <P>
            Use <code className="text-sm bg-slate-200 px-1 rounded">lexisync-react</code> for a drop-in provider and hooks. See the monorepo example at{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">examples/basic-app</code>.
          </P>
          <Code>{`npm install lexisync-react lexisync i18next react-i18next

import { LexiSyncProvider, useT } from 'lexisync-react';

function Title() {
  const t = useT();
  return <h1>{t('title')}</h1>;
}

export function App() {
  return (
    <LexiSyncProvider
      projectId="…"
      apiKey="sk_…"
      apiUrl="${apiBase}"
      version="latest"
      saveMissing
      ns="common"
    >
      <Title />
    </LexiSyncProvider>
  );
}`}</Code>

          <H2 id="cdn">CDN &amp; versions</H2>
          <P>
            Working copy is always <code className="text-sm bg-slate-200 px-1 rounded">latest</code>. Publishing creates immutable slices served with long cache headers:
          </P>
          <Code>{`GET ${apiBase}/api/cdn/{projectId}/{version}/{lng}/{namespace}

# Examples
GET ${apiBase}/api/cdn/clx…/latest/en/common
GET ${apiBase}/api/cdn/clx…/production/en/common
GET ${apiBase}/api/cdn/clx…/1.0.0/nl/common

# Publish (API)
POST ${apiBase}/api/publish
x-api-key: sk_…
{ "projectId": "clx…", "version": "production" }`}</Code>

          <H2 id="runtime">Runtime fetch (manual)</H2>
          <P>Prefer the CDN path (flat JSON map) for production apps:</P>
          <Code>{`const url = "${apiBase}/api/cdn/" + projectId + "/production/" + locale + "/common";
const res = await fetch(url, { next: { revalidate: 3600 } });
const messages = await res.json(); // { "title": "…", "cta": "…" }`}</Code>
          <P>
            Legacy array shape still works via{' '}
            <code className="text-sm bg-slate-200 px-1 rounded">GET /api/translations</code> for tooling.
          </P>

          <H2 id="plans">Plans & limits</H2>
          {pricing ? (
            <>
              <Table
                headers={['Plan', 'Price', 'Projects', 'Keys', 'Storage', 'CDN/hr']}
                rows={[
                  [
                    PLANS.free.name,
                    '€0',
                    String(PLANS.free.maxProjects),
                    String(PLANS.free.maxKeys),
                    '1.5 MB',
                    String(PLANS.free.maxCdnReadsPerHour),
                  ],
                  [
                    PLANS.pro.name,
                    `€${PLANS.pro.priceMonthly}/mo`,
                    String(PLANS.pro.maxProjects),
                    String(PLANS.pro.maxKeys),
                    '50 MB',
                    String(PLANS.pro.maxCdnReadsPerHour),
                  ],
                  [
                    PLANS.enterprise.name,
                    `€${PLANS.enterprise.priceMonthly}/mo`,
                    String(PLANS.enterprise.maxProjects),
                    String(PLANS.enterprise.maxKeys),
                    '500 MB',
                    String(PLANS.enterprise.maxCdnReadsPerHour),
                  ],
                ]}
              />
              <P>
                Exceeding key/storage limits returns{' '}
                <code className="text-sm bg-slate-200 px-1 rounded">403</code>. Oversized values return{' '}
                <code className="text-sm bg-slate-200 px-1 rounded">413</code>. CDN over-quota returns{' '}
                <code className="text-sm bg-slate-200 px-1 rounded">429</code>. See{' '}
                <Link href="/pricing" className="text-sky-600 underline">
                  pricing
                </Link>{' '}
                to upgrade.
              </P>
            </>
          ) : (
            <>
              <P>
                Public signup is currently on the <strong>free</strong> tier only (paid plans / Stripe are
                feature-flagged off until enabled).
              </P>
              <Table
                headers={['Limit', 'Free tier']}
                rows={[
                  ['Projects', String(free.maxProjects)],
                  ['Keys', String(free.maxKeys)],
                  ['Max value size', `${free.maxValueBytes} bytes (~2 KiB)`],
                  ['Catalog storage', `${Math.round(free.maxStorageBytes / 1024)} KiB text`],
                  ['CDN reads / hour / project', String(free.maxCdnReadsPerHour)],
                ]}
              />
              <P>
                These caps exist so one free account cannot fill the database or rack up egress by stuffing
                megabytes into every key and hammering the CDN from proxies.
              </P>
            </>
          )}

          {pricing && (
            <>
              <H2 id="billing">Billing</H2>
              <P>
                Step 3 of onboarding opens <strong>Stripe Checkout</strong> for Pro or Enterprise. Free plan
                skips payment. After subscribing, manage payment method, invoices, and cancellation in{' '}
                <strong>Dashboard → Billing</strong> (Stripe Customer Portal).
              </P>
              <P>
                Webhooks at <code className="text-sm bg-slate-200 px-1 rounded">/api/webhooks/stripe</code> keep{' '}
                <code className="text-sm bg-slate-200 px-1 rounded">plan</code> and subscription status in sync.
                Operators: see <code className="text-sm bg-slate-200 px-1 rounded">STRIPE_SETUP.md</code> in the
                repo.
              </P>
            </>
          )}

          <H2 id="self-host">Self-host & environment</H2>
          <P>Deploy on Vercel (or Node) with PostgreSQL — e.g. Neon via Vercel Storage integration.</P>
          <Table
            headers={['Variable', 'Required', 'Notes']}
            rows={[
              ['POSTGRES_PRISMA_URL / POSTGRES_URL_NON_POOLING', 'Yes', 'Neon on Vercel; Prisma uses pooled + direct URLs.'],
              ['SESSION_SECRET', 'Yes', '32+ random characters for dashboard sessions.'],
              ['NEXT_PUBLIC_APP_URL', 'Yes', 'Public origin, e.g. https://lexisync-six.vercel.app'],
              ['NEXT_PUBLIC_FEATURE_PRICING', 'No', 'Set true to show Pricing UI + Stripe checkout (default off).'],
              ['STRIPE_SECRET_KEY', 'Paid plans', 'From Stripe Dashboard or Vercel Stripe integration.'],
              ['STRIPE_WEBHOOK_SECRET', 'Paid plans', 'Signing secret for /api/webhooks/stripe.'],
              ['STRIPE_PRICE_PRO / STRIPE_PRICE_ENTERPRISE', 'Paid plans', 'Stripe Price IDs; run npm run setup:stripe.'],
            ]}
          />
          <Code>{`cp .env.example .env
npm install
npx prisma db push
npm run dev`}</Code>

          <H2 id="errors">Errors</H2>
          <Table
            headers={['Status', 'Meaning']}
            rows={[
              ['401', 'Missing or invalid x-api-key on write endpoints.'],
              ['403', 'Key or storage limit exceeded for your plan.'],
              ['404', 'Project not found or not in your organization.'],
              ['413', 'Single translation value exceeds maxValueBytes for plan.'],
              ['429', 'CDN rate limit exceeded (per IP / per project).'],
              ['503', 'Paid checkout requested but Stripe price env vars not configured.'],
            ]}
          />

          <div className="mt-16 p-6 rounded-2xl bg-sky-50 border border-sky-100">
            <p className="font-semibold text-slate-900 mb-2">Need help?</p>
            <p className="text-slate-600 text-sm mb-4">
              Open the dashboard to copy project IDs and API keys, or run through onboarding again for a new organization.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/login?returnTo=/onboarding/1"
                className="inline-flex bg-sky-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-sky-700"
              >
                Get started
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex border border-slate-300 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white"
              >
                Dashboard
              </Link>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}