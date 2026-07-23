import Link from 'next/link';
import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';
import { PLANS } from '@/lib/plans';
import { MarketingShell } from '@/components/marketing-shell';
import { DocsSidebar } from '@/components/docs-sidebar';

const SECTIONS = [
  { id: 'start', label: 'Get started' },
  { id: 'dashboard', label: 'Dashboard UI' },
  { id: 'concepts', label: 'Concepts' },
  { id: 'workflow', label: 'Publish workflow' },
  { id: 'revisions', label: 'Revisions & rollback' },
  { id: 'npm', label: 'npm: lexisync' },
  { id: 'cli', label: 'CLI reference' },
  { id: 'i18next', label: 'i18next backend' },
  { id: 'react', label: 'React SDK' },
  { id: 'cdn', label: 'CDN' },
  { id: 'api', label: 'HTTP API' },
  { id: 'keys', label: 'API keys' },
  { id: 'ai', label: 'AI translate' },
  { id: 'plans', label: 'Plans & limits' },
  { id: 'billing', label: 'Billing' },
  { id: 'errors', label: 'Errors' },
] as const;

function Code({ children }: { children: string }) {
  return (
    <pre className="bg-slate-900 text-slate-100 text-sm p-4 rounded-xl overflow-x-auto border border-slate-800 leading-relaxed my-4">
      <code>{children.trim()}</code>
    </pre>
  );
}

function Inline({ children }: { children: ReactNode }) {
  return (
    <code className="text-[13px] bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded font-mono">
      {children}
    </code>
  );
}

function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-2xl font-bold text-slate-900 mt-16 mb-4 scroll-mt-28 first:mt-0">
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

function Ol({ children }: { children: ReactNode }) {
  return <ol className="list-decimal pl-5 text-slate-600 space-y-3 mb-6">{children}</ol>;
}

function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto mb-6 rounded-xl border border-slate-200 shadow-sm">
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

function Callout({
  title,
  children,
  tone = 'sky',
}: {
  title: string;
  children: ReactNode;
  tone?: 'sky' | 'amber' | 'violet' | 'slate';
}) {
  const tones = {
    sky: 'bg-sky-50 border-sky-100 text-sky-950',
    amber: 'bg-amber-50 border-amber-100 text-amber-950',
    violet: 'bg-violet-50 border-violet-100 text-violet-950',
    slate: 'bg-slate-50 border-slate-200 text-slate-800',
  };
  return (
    <div className={`rounded-2xl border p-5 mb-6 ${tones[tone]}`}>
      <p className="font-semibold mb-1">{title}</p>
      <div className="text-sm leading-relaxed opacity-90">{children}</div>
    </div>
  );
}

function StepCard({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3 mb-2">
        <span className="w-8 h-8 rounded-lg bg-sky-600 text-white text-sm font-bold flex items-center justify-center">
          {n}
        </span>
        <h3 className="font-semibold text-slate-900">{title}</h3>
      </div>
      <div className="text-sm text-slate-600 leading-relaxed pl-11">{children}</div>
    </div>
  );
}

export function Documentation() {
  const apiBase = 'https://lexisync.app';
  const cdnBase = 'https://cdn.lexisync.app';
  const pricing = isPricingEnabled();
  const free = PLANS.free;
  const pro = PLANS.pro;
  const nav = SECTIONS.filter((s) => pricing || (s.id !== 'billing' && s.id !== 'plans'));

  return (
    <MarketingShell active="docs" wide>
      <div className="flex items-start gap-10">
        <DocsSidebar sections={nav} />

        <article className="min-w-0 max-w-3xl flex-1 pb-24">
          {/* Hero */}
          <div className="mb-10">
            <p className="text-sky-600 font-medium text-sm mb-2">Documentation</p>
            <h1 className="text-4xl md:text-5xl font-bold text-slate-900 mb-4 tracking-tight leading-tight">
              Build with LexiSync
            </h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-2xl">
              Cloud translation management for product teams. Sync keys from your repo, edit in the
              dashboard, publish immutable CDN versions, and load strings with{' '}
              <Inline>lexisync</Inline> or <Inline>lexisync-react</Inline>.
            </p>
            <div className="flex flex-wrap gap-3 mt-6">
              <Link
                href="/login?returnTo=/onboarding/1"
                className="inline-flex items-center bg-sky-600 hover:bg-sky-500 text-white px-4 py-2.5 rounded-lg text-sm font-semibold"
              >
                Open dashboard
              </Link>
              <a
                href="#npm"
                className="inline-flex items-center border border-slate-300 hover:border-slate-400 bg-white text-slate-800 px-4 py-2.5 rounded-lg text-sm font-medium"
              >
                Install npm package
              </a>
              <a
                href={`${apiBase}/api/v1`}
                className="inline-flex items-center border border-slate-300 hover:border-slate-400 bg-white text-slate-800 px-4 py-2.5 rounded-lg text-sm font-medium"
                target="_blank"
                rel="noreferrer"
              >
                API discovery
              </a>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 mb-12">
            {[
              { t: 'Dashboard', d: 'Projects, editor, publish, billing' },
              { t: 'npm CLI + backend', d: 'sync · pull · publish · i18next' },
              { t: 'CDN', d: 'Versioned JSON, no auth, edge-cache' },
            ].map((c) => (
              <div
                key={c.t}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <p className="font-semibold text-slate-900 text-sm">{c.t}</p>
                <p className="text-xs text-slate-500 mt-1">{c.d}</p>
              </div>
            ))}
          </div>

          {/* START */}
          <H2 id="start">Get started</H2>
          <P>
            LexiSync is a <strong>hosted SaaS</strong>. You don’t install a server — create an
            account, grab keys, and point your app at the cloud API / CDN.
          </P>
          <div className="grid gap-4 mb-8">
            <StepCard n={1} title="Sign in">
              <Link href="/login" className="text-sky-600 font-medium underline">
                Sign in
              </Link>{' '}
              with GitHub, Google, or Microsoft. We create a personal workspace on first login.
            </StepCard>
            <StepCard n={2} title="Finish onboarding">
              Name your organization, create a project, copy your{' '}
              <Inline>sk_…</Inline> secret key and project id.
            </StepCard>
            <StepCard n={3} title="Push source strings">
              <Inline>npx lexisync sync</Inline> from CI or your laptop — or enable{' '}
              <Inline>saveMissing</Inline> in the app against version <Inline>latest</Inline>.
            </StepCard>
            <StepCard n={4} title="Translate & publish">
              Edit in <strong>Dashboard → project → Translate & publish</strong>, then publish a
              version (e.g. <Inline>production</Inline>). Apps load that version from the CDN.
            </StepCard>
          </div>
          <Code>{`npm install lexisync
# optional peers for React apps:
npm install lexisync-react i18next react-i18next

export LEXISYNC_API_KEY=sk_your_secret
export LEXISYNC_API_URL=${apiBase}

npx lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
npx lexisync publish -p YOUR_PROJECT_ID -v production`}</Code>

          {/* DASHBOARD UI */}
          <H2 id="dashboard">Dashboard UI (user guide)</H2>
          <P>
            Everything product managers and developers need lives under{' '}
            <Link href="/dashboard" className="text-sky-600 underline">
              /dashboard
            </Link>
            .
          </P>

          <H3>Projects</H3>
          <Ul>
            <li>List of projects in your org; click one to open the catalog editor.</li>
            <li>Create a project from the dashboard (subject to plan limits).</li>
            <li>Usage meters: keys, storage, project count vs plan caps.</li>
          </Ul>

          <H3>Translate & publish (catalog editor)</H3>
          <Ul>
            <li>
              <strong>Columns to show</strong> — toggle languages (e.g. <Inline>en</Inline> +{' '}
              <Inline>nl</Inline>) side by side. Blur a cell to save the working copy (creates a
              revision).
            </li>
            <li>
              <strong>Add language</strong> — register a new locale code; fill translations then
              publish.
            </li>
            <li>
              <strong>AI translate</strong> (Pro) — fills only missing/empty targets (or keys where
              source changed after a prior AI run). 60s cooldown bar between runs. Origin tagged{' '}
              <Inline>ai</Inline>.
            </li>
            <li>
              <strong>Publish catalog</strong> — freezes the <em>entire</em> catalog (all namespaces
              × all languages) into a named version such as <Inline>production</Inline>. Creates a{' '}
              <strong>PublicationManifest</strong> (exact revision IDs + value snapshots) then
              materializes CDN via an outbox job.
            </li>
            <li>
              <strong>Releases & history</strong> — list publication manifests, <em>Restore to CDN</em>{' '}
              (rollback without editing the working copy), diff two manifests, per-key revision
              history + restore into the editor.
            </li>
            <li>
              <strong>CDN stats & audit</strong> — download hits per version; who published when.
            </li>
            <li>
              Cell badges: <Inline>stale</Inline> when source changed after a target was last set;
              origin (<Inline>ai</Inline>, <Inline>sync</Inline>, …).
            </li>
          </Ul>

          <Callout title="Working copy vs published" tone="violet">
            Edits land on the live working copy (conceptually version <Inline>latest</Inline>). CDN
            apps should pin <Inline>production</Inline> (or a tag) after Publish. That snapshot is
            reconstructible from its <strong>PublicationManifest</strong>. Rolling back a CDN tag
            does <em>not</em> rewrite editor strings — only the published catalog.
          </Callout>

          <H3>API keys (Settings)</H3>
          <Ul>
            <li>
              <Inline>sk_…</Inline> — legacy org secret: full scopes (read + write + publish). CLI,
              CI, server only.
            </li>
            <li>
              <Inline>pub_…</Inline> — public, read-only API (CDN usually needs no key).
            </li>
            <li>
              <strong>Scoped credentials</strong> — create extra <Inline>sk_…</Inline> keys with a
              subset of scopes: <Inline>read</Inline>, <Inline>source:write</Inline>,{' '}
              <Inline>translation:write</Inline>, <Inline>publish</Inline>. Full key shown once at
              creation.
            </li>
            <li>
              <strong>Rotate</strong> secret and/or public org keys from Dashboard → Settings
              (confirm dialog). Old values stop working immediately — update{' '}
              <Inline>LEXISYNC_API_KEY</Inline> in CLI/CI. API:{' '}
              <Inline>{`POST /api/org/keys { "action":"rotate", "which":"secret"|"public"|"both" }`}</Inline>
              .
            </li>
          </Ul>

          <H3>Billing</H3>
          <P>
            Upgrade to Pro via Stripe Checkout, manage cards/invoices in the Stripe Customer Portal.
            Failed payments get a grace window; then entitlements fall back to Free limits.
          </P>

          <H3>Language switcher (platform UI)</H3>
          <P>
            The LexiSync product UI itself is localized. The switcher loads available languages from
            the published catalog CDN for the dogfood project — same mechanism your apps use.
          </P>

          {/* CONCEPTS */}
                    <H2 id="concepts">Concepts</H2>
                    <Table
                      headers={['Term', 'Meaning']}
                      rows={[
                        ['Organization', 'Your workspace: plan, billing, API keys, members.'],
                        ['Project', 'One product or app (own keys, languages, CDN catalogs).'],
                        ['Namespace', 'Bucket of keys — e.g. common, auth, marketing.'],
                        ['Key', 'Stable id inside a namespace, e.g. nav.signIn.'],
                        ['Translation (head)', 'Current working-copy value for a key × language.'],
                        ['Source revision', 'Immutable snapshot when the reference language changes.'],
                        [
                          'Translation revision',
                          'Append-only history of a target (or source) value + origin + actor.',
                        ],
                        [
                          'Stale',
                          'Target marked when source advanced after the target was last written.',
                        ],
                        ['Version latest', 'Editable working copy (dev / saveMissing).'],
                        [
                          'Publication manifest',
                          'Exact revision IDs + value snapshots for one publish; CDN is built from this.',
                        ],
                        [
                          'Published version / tag',
                          'CDN floating tag (production, staging, …) materialised from a manifest.',
                        ],
                        [
                          'Outbox event',
                          'DB-side job after commit (e.g. publish.artifacts) — retry-safe side effects.',
                        ],
                      ]}
                    />

                    {/* WORKFLOW */}
                    <H2 id="workflow">Locize-style publish workflow</H2>
                    <Table
                      headers={['Step', 'Where', 'What']}
                      rows={[
                        ['1. Keys', 'Dashboard / CLI', 'Create project; copy projectId + sk_'],
                        ['2. Source', 'CLI sync / saveMissing', 'Push en (or reference) into working copy'],
                        ['3. Translate', 'Dashboard editor / AI', 'Fill targets; revisions + stale flags'],
                        ['4. Publish', 'UI or lexisync publish', 'Manifest → outbox → CDN tag'],
                        ['5. Ship', 'App CDN client', 'version: "production"'],
                        ['6. Rollback (optional)', 'Releases tab', 'Restore CDN from older manifest'],
                      ]}
                    />
                    <Code>{`# 1) Source
          npx lexisync sync -p $PROJECT_ID -f ./locales/en/common.json -l en -n common

          # 2) Optional: more namespaces / languages
          npx lexisync sync -p $PROJECT_ID -f ./locales/nl/common.json -l nl -n common

          # 3) After UI review…
          npx lexisync publish -p $PROJECT_ID -v production

          # 4) App loads:
          # GET ${apiBase}/api/cdn/$PROJECT_ID/production/en/common`}</Code>

                    {/* REVISIONS */}
                    <H2 id="revisions">Revisions, manifests & rollback</H2>
                    <P>
                      LexiSync treats every meaningful write and every publish as reproducible history — not a
                      silent overwrite. That lets you inspect origin, diff releases, and restore a CDN tag
                      without rewriting the editor.
                    </P>

                    <H3>What happens on write</H3>
                    <Ul>
                      <li>
                        Dashboard cell save, CLI <Inline>sync</Inline>, and AI translate all go through one
                        write path.
                      </li>
                      <li>
                        Each change appends a <strong>TranslationRevision</strong> (value, origin, actor).
                        Origins: <Inline>human</Inline>, <Inline>ai</Inline>, <Inline>sync</Inline>,{' '}
                        <Inline>import</Inline>, <Inline>restore</Inline>, <Inline>system</Inline>.
                      </li>
                      <li>
                        When the <strong>source / reference language</strong> changes, a{' '}
                        <strong>SourceRevision</strong> is created and other languages for that key are marked{' '}
                        <Inline>stale</Inline> (plus a quality issue <Inline>stale_target</Inline>).
                      </li>
                    </Ul>

                    <H3>What happens on publish</H3>
                    <Ol>
                      <li>
                        Build a <strong>PublicationManifest</strong> with one entry per key × language:
                        revision IDs + a frozen value snapshot.
                      </li>
                      <li>
                        Enqueue an <strong>OutboxEvent</strong> <Inline>publish.artifacts</Inline> in the same
                        DB transaction.
                      </li>
                      <li>
                        Process the outbox: upload Blob slices and upsert <Inline>PublishedCatalog</Inline>.
                        Retries are idempotent (content-hash objects; same outbox key).
                      </li>
                    </Ol>
                    <Callout title="Idempotency" tone="sky">
                      Pass optional <Inline>idempotencyKey</Inline> on <Inline>POST /api/publish</Inline> so a
                      retried client request does not create a duplicate successful publish. Failed materialize
                      can be retried with <Inline>{`{ "action": "retry_outbox" }`}</Inline>.
                    </Callout>

                    <H3>Two kinds of “restore”</H3>
                    <Table
                      headers={['Action', 'Touches working copy?', 'Touches CDN?', 'Where']}
                      rows={[
                        [
                          'Restore to CDN',
                          'No',
                          'Yes — rewrites the version tag from a prior manifest',
                          'Project → Releases & history',
                        ],
                        [
                          'Restore revision',
                          'Yes — new revision with origin=restore',
                          'No (until you publish again)',
                          'Key history drawer',
                        ],
                      ]}
                    />
                    <P>
                      <strong>Restore to CDN</strong> is the safe production rollback: apps pinned to{' '}
                      <Inline>production</Inline> serve the frozen snapshot again. Your in-progress editor
                      strings stay as they are.
                    </P>

                    <H3>Dashboard: Releases & history</H3>
                    <Ul>
                      <li>List every publication manifest (status, source, actor, entry count).</li>
                      <li>
                        <strong>Restore to CDN</strong> on a published manifest (confirm dialog).
                      </li>
                      <li>
                        <strong>Diff A vs B</strong> — added / removed / changed entries between two freezes.
                      </li>
                      <li>
                        Per-cell <strong>history</strong> — revision list with inline diff vs previous + restore
                        into the working copy.
                      </li>
                    </Ul>

                    <H3>HTTP API (session or API key)</H3>
                    <Code>{`# List manifests
          curl -H "Cookie: …" \\
            "${apiBase}/api/publish?projectId=$PROJECT_ID&manifests=1"

          # Manifest detail (entries + snapshots)
          curl -H "x-api-key: $LEXISYNC_API_KEY" \\
            "${apiBase}/api/publish?projectId=$PROJECT_ID&manifestId=$MANIFEST_ID"

          # Diff two manifests
          curl -H "x-api-key: $LEXISYNC_API_KEY" \\
            "${apiBase}/api/publish?projectId=$PROJECT_ID&compareA=$ID_A&compareB=$ID_B"

          # Publish (optional idempotencyKey)
          curl -X POST -H "x-api-key: $LEXISYNC_API_KEY" -H "Content-Type: application/json" \\
            -d '{"projectId":"…","version":"production","idempotencyKey":"release-2026-03-01"}' \\
            ${apiBase}/api/publish

          # Rollback CDN tag from a prior manifest (does NOT edit working copy)
          curl -X POST -H "x-api-key: $LEXISYNC_API_KEY" -H "Content-Type: application/json" \\
            -d '{"action":"rollback","manifestId":"…","targetVersion":"production"}' \\
            ${apiBase}/api/publish

          # Retry failed outbox materialize
          curl -X POST -H "x-api-key: $LEXISYNC_API_KEY" -H "Content-Type: application/json" \\
            -d '{"action":"retry_outbox"}' \\
            ${apiBase}/api/publish

          # Key revision history
          curl -H "x-api-key: $LEXISYNC_API_KEY" \\
            "${apiBase}/api/history?projectId=$PROJECT_ID&keyId=$KEY_ID&languageCode=nl"

          # Open quality issues (e.g. stale_target)
          curl -H "x-api-key: $LEXISYNC_API_KEY" \\
            "${apiBase}/api/history?projectId=$PROJECT_ID&issues=1"

          # Restore a translation revision into the working copy
          curl -X POST -H "Cookie: …" -H "Content-Type: application/json" \\
            -d '{"action":"restore","revisionId":"…"}' \\
            ${apiBase}/api/history`}</Code>

                    <H3>Scoped API keys</H3>
                    <P>
                      Legacy org <Inline>sk_</Inline> has all scopes. Create narrower keys from Settings (or{' '}
                      <Inline>POST /api/org/keys</Inline>):
                    </P>
                    <Table
                      headers={['Scope', 'Allows']}
                      rows={[
                        [<Inline key="r">read</Inline>, 'Read catalogs / project metadata via API'],
                        [<Inline key="s">source:write</Inline>, 'Write reference-language strings (sync EN, …)'],
                        [
                          <Inline key="t">translation:write</Inline>,
                          'Write target languages (sync NL, AI, editor via key)',
                        ],
                        [<Inline key="p">publish</Inline>, 'Publish and rollback CDN manifests'],
                      ]}
                    />
                    <Code>{`curl -X POST -H "Cookie: …" -H "Content-Type: application/json" \\
            -d '{"name":"CI publish","scopes":["read","publish"]}' \\
            ${apiBase}/api/org/keys
          # → { "key": "sk_…", "scopes": ["read","publish"], … }  # store once`}</Code>

                    {/* NPM */}
          <H2 id="npm">npm package: lexisync</H2>
          <P>
            Official package: <strong>CLI</strong>, <strong>i18next backend</strong>, and small{' '}
            <strong>HTTP client</strong>. Node.js ≥ 18.
          </P>
          <Code>{`npm install lexisync
# i18next peer when using the backend:
npm install i18next

npx lexisync --help`}</Code>
          <Table
            headers={['Import', 'Use']}
            rows={[
              [<Inline key="a">lexisync</Inline>, 'Default export = i18next backend class'],
              [<Inline key="b">lexisync/backend</Inline>, 'Same backend (explicit path)'],
              [<Inline key="c">lexisync/client</Inline>, 'discoverApi, sync helpers, publish…'],
              [<Inline key="d">bin: lexisync</Inline>, 'CLI on PATH via npx or global install'],
            ]}
          />
          <P>
            Config file: <Inline>~/.lexisync/config.json</Inline>. Env overrides:
          </P>
          <Table
            headers={['Variable', 'Description']}
            rows={[
              [<Inline key="e">LEXISYNC_API_URL</Inline>, `API host (default ${apiBase})`],
              [<Inline key="f">LEXISYNC_API_KEY</Inline>, 'Secret key for write ops'],
              [<Inline key="g">LEXISYNC_PROJECT_ID</Inline>, 'Optional default project'],
            ]}
          />

          {/* CLI */}
          <H2 id="cli">CLI reference</H2>
          <Code>{`lexisync init [-n name]     # bootstrap hints / org notes
lexisync sync  -p <projectId> -f <file.json> -l <lng> [-n namespace]
lexisync pull  -p <projectId> -n <ns> -l <lng> [-v latest|production] -o <file>
lexisync publish -p <projectId> -v <version>
lexisync versions -p <projectId>

# Global where supported:
#   --api-url  --api-key
#   env LEXISYNC_API_URL  LEXISYNC_API_KEY`}</Code>
          <H3>sync</H3>
          <P>
            Uploads a nested or flat JSON locale file into the project working copy. Creates
            namespaces and keys as needed. Subject to plan limits (keys, source words, storage).
          </P>
          <H3>publish</H3>
          <P>
            Snapshots the full working copy into a <strong>PublicationManifest</strong>, then
            materializes CDN slices via the outbox. Re-publishing the same version name replaces the
            floating tag; previous manifests remain for rollback/diff.
          </P>
          <H3>pull</H3>
          <P>Downloads one namespace × language for offline builds or git commits.</P>

          {/* I18NEXT */}
          <H2 id="i18next">i18next backend</H2>
          <P>
            Drop-in backend that reads from the LexiSync CDN (and can write missing keys to{' '}
            <Inline>latest</Inline>).
          </P>
          <Code>{`import i18next from 'i18next';
import LexiSyncBackend from 'lexisync';

await i18next.use(LexiSyncBackend).init({
  lng: 'en',
  fallbackLng: 'en',
  ns: ['common', 'auth'],
  defaultNS: 'common',
  backend: {
    projectId: process.env.LEXISYNC_PROJECT_ID,
    apiUrl: '${apiBase}',
    // Use public or secret key for saveMissing; CDN reads need no key
    apiKey: process.env.LEXISYNC_API_KEY,
    version: process.env.NODE_ENV === 'production' ? 'production' : 'latest',
  },
  saveMissing: process.env.NODE_ENV !== 'production',
  saveMissingTo: 'current',
  partialBundledLanguages: true,
});

i18next.t('nav.signIn');`}</Code>
          <Callout title="Production tip" tone="amber">
            Pin <Inline>version: &quot;production&quot;</Inline> in production builds. Keep{' '}
            <Inline>saveMissing</Inline> off in prod so random users can’t fill your catalog.
          </Callout>

          {/* REACT */}
          <H2 id="react">React SDK (lexisync-react)</H2>
          <Code>{`npm install lexisync-react lexisync i18next react-i18next`}</Code>
          <Code>{`import { LexiSyncProvider, useLexiSync, useT } from 'lexisync-react';

export function App() {
  return (
    <LexiSyncProvider
      projectId={import.meta.env.VITE_LEXISYNC_PROJECT_ID}
      apiUrl="${apiBase}"
      version="production"
      lng="en"
      ns={['common', 'marketing']}
      // apiKey + saveMissing only for local/dev against "latest"
    >
      <Page />
    </LexiSyncProvider>
  );
}

function Page() {
  const t = useT();
  const { changeLanguage, languages, status } = useLexiSync();
  return (
    <>
      <h1>{t('headline')}</h1>
      <select
        value={/* current lng */}
        onChange={(e) => void changeLanguage(e.target.value)}
      >
        {languages?.map((l) => (
          <option key={l.code} value={l.code}>{l.name || l.code}</option>
        ))}
      </select>
      <p className="text-xs opacity-60">{status}</p>
    </>
  );
}`}</Code>
          <P>
            Provider wires i18next + LexiSync backend, exposes language list (from CDN meta when
            available), reload, and status (<Inline>loading</Inline> / <Inline>ready</Inline> /{' '}
            <Inline>error</Inline>).
          </P>

          {/* CDN */}
          <H2 id="cdn">CDN</H2>
          <P>
            Public, Blob-backed JSON maps on a dedicated host — no API key, no database on the hot path.
            Floating tags (e.g. <Inline>production</Inline>) revalidate immediately after publish.
          </P>
          <Code>{`# Preferred (cdn.lexisync.app)
GET ${cdnBase}/{projectId}/{version}/{lng}/{namespace}.json
GET ${cdnBase}/{projectId}/{version}/languages

# Also on the app host
GET ${apiBase}/cdn/{projectId}/{version}/{lng}/{namespace}

# Immutable content-hash URL (1y cache)
GET ${cdnBase}/{projectId}/immutable/{hash}/{lng}/{namespace}.json

# Examples
${cdnBase}/cm_xxx/production/en/common.json
${cdnBase}/cm_xxx/production/languages
${apiBase}/cdn/cm_xxx/latest/nl/auth`}</Code>
          <Table
            headers={['Version', 'Cache', 'Use for']}
            rows={[
              [<Inline key="l">latest</Inline>, 'Short (≈30s)', 'Dev, saveMissing, preview'],
              [
                <Inline key="p">production</Inline>,
                'Tag: max-age=0 (live after publish)',
                'Production apps',
              ],
              ['immutable/{hash}', '1 year, immutable', 'Pin exact content in builds'],
              ['semver / tags', 'Same as production tag', 'Staged releases'],
            ]}
          />
          <P>
            Response shape: flat object <Inline>{`{ "nav.signIn": "Sign in", ... }`}</Inline>.
            npm packages default to <Inline>{cdnBase}</Inline> when using the production API host.
          </P>

          {/* API */}
          <H2 id="api">HTTP API</H2>
          <P>
            Machine-first surface under <Inline>/api/v1</Inline>. Discover endpoints:
          </P>
          <Code>{`curl ${apiBase}/api/v1
curl ${apiBase}/api/v1/openapi.json

# Auth
curl -H "x-api-key: sk_…" ${apiBase}/api/v1/me
# or: Authorization: Bearer sk_…`}</Code>
          <H3>Client helpers</H3>
          <Code>{`const {
  discoverApi,
  getMe,
  listLanguages,
  downloadCatalog,
  reportMissing,
  publishVersion,
} = require('lexisync/client');

const apiUrl = '${apiBase}';
const apiKey = process.env.LEXISYNC_API_KEY;
const projectId = process.env.LEXISYNC_PROJECT_ID;

await getMe({ apiUrl, apiKey });
await listLanguages({ apiUrl, apiKey, projectId });
await downloadCatalog({ apiUrl, apiKey, projectId, version: 'production', format: 'nested' });
await reportMissing({
  apiUrl, apiKey, projectId,
  namespace: 'common', languageCode: 'en',
  keys: { 'cta.try': 'Try now' },
});
await publishVersion({ apiUrl, apiKey, projectId, version: 'production' });`}</Code>
          <H3>Useful routes</H3>
          <Table
            headers={['Method', 'Path', 'Notes']}
            rows={[
              ['GET', '/api/v1/me', 'Org + plan'],
              ['GET/POST', '/api/v1/projects', 'List / create'],
              ['POST', '/api/v1/projects/:id/versions', 'Publish (v1)'],
              ['GET', '/api/v1/projects/:id/languages', 'Locales'],
              ['POST', '/api/sync', 'Bulk sync working copy (CLI); writes revisions'],
              ['POST', '/api/publish', 'Publish / rollback / retry_outbox'],
              ['GET', '/api/publish?manifests=1', 'List publication manifests'],
              ['GET', '/api/publish?compareA&compareB', 'Diff two manifests'],
              ['GET', '/api/history', 'Key revisions or quality issues'],
              ['POST', '/api/history', 'Restore a translation revision'],
              ['GET/POST/DELETE', '/api/org/keys', 'Legacy + scoped API credentials'],
              ['GET', '/api/cdn/...', 'Public catalogs'],
            ]}
          />

          {/* KEYS */}
          <H2 id="keys">API keys & security</H2>
          <Ul>
            <li>
              <strong>
                Secret <Inline>sk_</Inline> (org default)
              </strong>{' '}
              — full scopes: read, source:write, translation:write, publish. CI secrets, server env,
              local CLI. Never ship to browsers in production.
            </li>
            <li>
              <strong>
                Public <Inline>pub_</Inline>
              </strong>{' '}
              — read-only API. CDN often needs no key at all.
            </li>
            <li>
              <strong>Scoped credentials</strong> — additional <Inline>sk_</Inline> keys with a
              subset of scopes (e.g. CI that may only <Inline>publish</Inline>). Create via Settings
              or <Inline>POST /api/org/keys</Inline>; revoke with{' '}
              <Inline>DELETE /api/org/keys?id=…</Inline>.
            </li>
            <li>Prefer env vars over committing <Inline>~/.lexisync/config.json</Inline>.</li>
          </Ul>

          {/* AI */}
          <H2 id="ai">AI translate (Pro)</H2>
          <P>
            In the catalog editor, pick a target language and run <strong>Translate dirty</strong>.
            Only missing/empty strings (or AI-stale after source edits) are sent to GPT-5 nano via
            Vercel AI Gateway. Manual translations without an AI fingerprint are left alone.
          </P>
          <Ul>
            <li>Max batch size per run (server-enforced).</li>
            <li>60-second regeneration cooldown with progress bar.</li>
            <li>Free plan: feature locked — upgrade in Billing.</li>
          </Ul>

          {/* PLANS */}
          {pricing && (
            <>
              <H2 id="plans">Plans & limits</H2>
              <Table
                headers={['', free.name, pro.name]}
                rows={[
                  ['Price', '€0', `€${pro.priceMonthly}/mo`],
                  ['Source words', String(free.maxSourceWords), String(pro.maxSourceWords)],
                  ['Languages', String(free.maxLanguages), 'Unlimited'],
                  ['Namespaces', String(free.maxNamespaces), 'Unlimited'],
                  ['CDN / month', free.maxCdnReadsPerMonth.toLocaleString(), pro.maxCdnReadsPerMonth.toLocaleString()],
                  ['AI translate', '—', 'GPT-5 nano'],
                  ['Projects', String(free.maxProjects), String(pro.maxProjects)],
                ]}
              />
              <P>
                Limits apply to the organization. Exceeding write quotas returns{' '}
                <Inline>403</Inline>; oversized values <Inline>413</Inline>; CDN overage{' '}
                <Inline>429</Inline>. See{' '}
                <Link href="/pricing" className="text-sky-600 underline">
                  pricing
                </Link>
                .
              </P>

              <H2 id="billing">Billing</H2>
              <Ul>
                <li>Upgrade from Dashboard → Billing (Stripe Checkout).</li>
                <li>Manage cards & cancel in Stripe Customer Portal.</li>
                <li>
                  Failed payment → <strong>7-day grace</strong> (Pro features retained), then
                  effective Free limits until payment succeeds.
                </li>
                <li>Cancel at period end keeps Pro until the subscription actually ends.</li>
              </Ul>
            </>
          )}

          {/* ERRORS */}
          <H2 id="errors">Errors</H2>
          <Table
            headers={['Status', 'Meaning']}
            rows={[
              ['401', 'Missing/invalid API key or session'],
              ['403', 'Plan limit, missing API scope, public key on write, or Pro-only feature'],
              ['404', 'Project / version / manifest / resource not found'],
              ['413', 'Translation value too large for plan'],
              ['429', 'CDN rate, monthly quota, or AI cooldown'],
              ['503', 'Checkout requested but Stripe not configured'],
            ]}
          />

          <div className="mt-16 p-8 rounded-2xl bg-gradient-to-br from-sky-600 to-sky-700 text-white shadow-lg">
            <p className="text-sky-100 text-sm font-medium mb-2">Ready to ship copy?</p>
            <h3 className="text-2xl font-bold mb-3">Create a workspace in minutes</h3>
            <p className="text-sky-100 text-sm mb-6 max-w-lg">
              Sign in, create a project, sync your locale files, publish production — then load from
              the CDN in any stack.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/login?returnTo=/onboarding/1"
                className="inline-flex bg-white text-sky-700 px-4 py-2.5 rounded-lg text-sm font-semibold hover:bg-sky-50"
              >
                Get started free
              </Link>
              <Link
                href="/pricing"
                className="inline-flex border border-sky-400/50 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-sky-500/30"
              >
                View pricing
              </Link>
            </div>
          </div>

          <p className="mt-10 text-xs text-slate-400">
            Package docs also ship on npm: <Inline>lexisync</Inline> · <Inline>lexisync-react</Inline>
            . API base: <Inline>{apiBase}</Inline>
          </p>
        </article>
      </div>
    </MarketingShell>
  );
}
