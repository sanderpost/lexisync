import Link from 'next/link';
import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';
import { PLANS } from '@/lib/plans';

const API_BASE = 'https://lexisync.app';
const CDN_BASE = 'https://cdn.lexisync.app';

function Code({ children }: { children: string }) {
  return (
    <pre className="my-4 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900 p-4 font-mono text-sm leading-relaxed text-slate-100">
      <code>{children.trim()}</code>
    </pre>
  );
}

function Inline({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
      {children}
    </code>
  );
}

function H2({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-4 mt-12 scroll-mt-28 text-2xl font-bold first:mt-0 text-slate-900">
      {children}
    </h2>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 mt-8 text-lg font-semibold text-slate-800">{children}</h3>;
}

function P({ children }: { children: ReactNode }) {
  return <p className="mb-4 leading-relaxed text-slate-600">{children}</p>;
}

function Ul({ children }: { children: ReactNode }) {
  return <ul className="mb-4 list-disc space-y-2 pl-5 text-slate-600">{children}</ul>;
}

function Ol({ children }: { children: ReactNode }) {
  return <ol className="mb-6 list-decimal space-y-3 pl-5 text-slate-600">{children}</ol>;
}

function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mb-6 overflow-x-auto rounded-xl border border-slate-200 shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            {headers.map((h) => (
              <th key={h} className="border-b border-slate-200 px-4 py-3 font-semibold">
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
    <div className={`mb-6 rounded-2xl border p-5 ${tones[tone]}`}>
      <p className="mb-1 font-semibold">{title}</p>
      <div className="text-sm leading-relaxed opacity-90">{children}</div>
    </div>
  );
}

function StepCard({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-2 flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-sm font-bold text-white">
          {n}
        </span>
        <h3 className="font-semibold text-slate-900">{title}</h3>
      </div>
      <div className="pl-11 text-sm leading-relaxed text-slate-600">{children}</div>
    </div>
  );
}

export function StartSection() {
  return (
    <>
      <P>
        LexiSync is a <strong>hosted SaaS</strong>. You don’t install a server — create an account,
        grab keys, and point your app at the cloud API / CDN.
      </P>
      <div className="mb-8 grid gap-4">
        <StepCard n={1} title="Sign in">
          <Link href="/login" className="font-medium text-sky-600 underline">
            Sign in
          </Link>{' '}
          with GitHub, Google, or Microsoft. We create a personal workspace on first login.
        </StepCard>
        <StepCard n={2} title="Finish onboarding">
          Name your organization, create a project, copy your <Inline>sk_…</Inline> secret key and
          project id.
        </StepCard>
        <StepCard n={3} title="Push source strings">
          <Inline>npx lexisync sync</Inline> from CI or your laptop — or enable{' '}
          <Inline>saveMissing</Inline> in the app against version <Inline>latest</Inline>.
        </StepCard>
        <StepCard n={4} title="Translate & publish">
          Edit in <strong>Dashboard → project → Translate & publish</strong>, then publish a version
          (e.g. <Inline>production</Inline>). Apps load that version from the CDN.
        </StepCard>
      </div>
      <Code>{`npm install lexisync
# optional peers for React apps:
npm install lexisync-react i18next react-i18next

export LEXISYNC_API_KEY=sk_your_secret
export LEXISYNC_API_URL=${API_BASE}

npx lexisync sync -p YOUR_PROJECT_ID -f ./locales/en.json -l en
npx lexisync publish -p YOUR_PROJECT_ID -v production`}</Code>
    </>
  );
}

export function DashboardSection() {
  return (
    <>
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
          <strong>Intelligence tab</strong> (Phase 3) — configure auto-translate policy, style
          guide, glossary; start fill-missing / refresh-stale jobs, retry quarantined segments, and
          drain the outbox. See the <Inline>Auto-translate</Inline> section.
        </li>
        <li>
          <strong>Publish catalog</strong> — freezes the <em>entire</em> catalog (all namespaces ×
          all languages) into a named version such as <Inline>production</Inline>. Creates a{' '}
          <strong>PublicationManifest</strong> (exact revision IDs + value snapshots) then
          materializes CDN via an outbox job.
        </li>
        <li>
          <strong>Releases & history</strong> — list publication manifests, <em>Restore to CDN</em>{' '}
          (rollback without editing the working copy), diff two manifests, per-key revision history
          + restore into the editor.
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
        Edits land on the live working copy (conceptually version <Inline>latest</Inline>). CDN apps
        should pin <Inline>production</Inline> (or a tag) after Publish. That snapshot is
        reconstructible from its <strong>PublicationManifest</strong>. Rolling back a CDN tag does
        <em> not</em> rewrite editor strings — only the published catalog.
      </Callout>

      <H3>API keys (Settings)</H3>
      <Ul>
        <li>
          <Inline>sk_…</Inline> — legacy org secret: full scopes (read + write + publish). CLI, CI,
          server only.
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
          <strong>Rotate</strong> secret and/or public org keys from Dashboard → Settings (confirm
          dialog). Old values stop working immediately — update <Inline>LEXISYNC_API_KEY</Inline> in
          CLI/CI. API:{' '}
          <Inline>{`POST /api/org/keys { "action":"rotate", "which":"secret"|"public"|"both" }`}</Inline>
          .
        </li>
      </Ul>

      <H3>Language switcher (platform UI)</H3>
      <P>
        The LexiSync product UI itself is localized. The switcher loads available languages from the
        published catalog CDN for the dogfood project — same mechanism your apps use.
      </P>
    </>
  );
}

export function ConceptsSection() {
  return (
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
        ['Stale', 'Target marked when source advanced after the target was last written.'],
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
  );
}

export function WorkflowSection() {
  return (
    <>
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
# GET ${API_BASE}/api/cdn/$PROJECT_ID/production/en/common`}</Code>
    </>
  );
}

export function RevisionsSection() {
  return (
    <>
      <P>
        LexiSync treats every meaningful write and every publish as reproducible history — not a
        silent overwrite. That lets you inspect origin, diff releases, and restore a CDN tag without
        rewriting the editor.
      </P>

      <H3>What happens on write</H3>
      <Ul>
        <li>
          Dashboard cell save, CLI <Inline>sync</Inline>, and AI translate all go through one write
          path.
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
          Build a <strong>PublicationManifest</strong> with one entry per key × language: revision
          IDs + a frozen value snapshot.
        </li>
        <li>
          Enqueue an <strong>OutboxEvent</strong> <Inline>publish.artifacts</Inline> in the same DB
          transaction.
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
        <Inline>production</Inline> serve the frozen snapshot again. Your in-progress editor strings
        stay as they are.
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
    </>
  );
}

export function NpmSection() {
  return (
    <>
      <P>Install the official package: CLI, i18next backend, and a small HTTP client.</P>
      <Code>{`npm install lexisync
# or yarn
yarn add lexisync`}</Code>
      <H3>CLI</H3>
      <Code>{`npx lexisync --help
npx lexisync sync -p $PROJECT_ID -f ./locales/en.json -l en
npx lexisync pull -p $PROJECT_ID -d ./locales -v production
npx lexisync publish -p $PROJECT_ID -v production`}</Code>
      <H3>Env</H3>
      <Table
        headers={['Variable', 'Required', 'Notes']}
        rows={[
          ['LEXISYNC_API_KEY', 'yes (writes)', 'sk_… secret — full or scoped credentials.'],
          ['LEXISYNC_API_URL', 'no', 'Default https://lexisync.app'],
          ['LEXISYNC_PROJECT_ID', 'no', 'Avoid -p on every call'],
          ['LEXISYNC_VERSION', 'no', 'Default latest (working copy)'],
        ]}
      />
    </>
  );
}

export function CliSection() {
  return (
    <>
      <P>
        <Inline>lexisync</Inline> ships a CLI in the same package. It talks to the v1 API using the
        secret key from your environment.
      </P>
      <Code>{`npx lexisync sync \\
  -p $PROJECT_ID              # project id
  -f ./locales/en/common.json # source file
  -l en                        # source language
  -n common                    # namespace (default: common)

# Override behaviour
  --dry-run                   # validate only, no writes
  --merge                     # merge into existing keys (default: replace)
  --review                    # mark as human (origin=human)`}</Code>
      <P>
        <strong>Pull</strong> writes the published catalog back to local files. Use it during
        on-boarding or to refresh cached translations.
      </P>
      <Code>{`npx lexisync pull -p $PROJECT_ID -d ./locales -v production`}</Code>
      <P>
        <strong>Publish</strong> takes a snapshot of the working copy and pushes it to the CDN under
        the given version tag.
      </P>
      <Code>{`npx lexisync publish -p $PROJECT_ID -v production

# Idempotent retry
npx lexisync publish -p $PROJECT_ID -v production --idempotency-key release-2026-03-01`}</Code>
    </>
  );
}

export function I18nextSection() {
  return (
    <>
      <P>
        LexiSync ships an i18next backend that loads from the CDN and (optionally) writes missing
        keys back to the working copy.
      </P>
      <Code>{`import i18next from 'i18next';
import { LexiSyncBackend } from 'lexisync/i18next';

await i18next
  .use(LexiSyncBackend)
  .init({
    backend: {
      projectId: process.env.LEXISYNC_PROJECT_ID!,
      version: 'production',
      apiUrl: 'https://lexisync.app',
      apiKey: undefined, // CDN is public; only set for working-copy writes
    },
    fallbackLng: 'en',
    ns: ['common'],
    defaultNS: 'common',
  });`}</Code>
      <H3>saveMissing</H3>
      <P>
        Pass <Inline>apiKey</Inline> with <Inline>source:write</Inline> scope to enable{' '}
        <Inline>saveMissing</Inline>. Missing keys are appended to the working copy as a revision
        with origin <Inline>saveMissing</Inline>.
      </P>
    </>
  );
}

export function ReactSection() {
  return (
    <>
      <P>
        <Inline>lexisync-react</Inline> provides a provider, hooks, and Suspense-friendly loaders.
      </P>
      <Code>{`import { LexiSyncProvider, useT } from 'lexisync-react';

<LexiSyncProvider
  projectId={process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID!}
  version="production"
  apiUrl="https://lexisync.app"
>
  <App />
</LexiSyncProvider>

function Greeting() {
  const { t, ready } = useT('common');
  if (!ready) return null;
  return <h1>{t('greeting')}</h1>;
}`}</Code>
      <P>
        Pair with <Inline>react-i18next</Inline> for the same translation API in components, or read
        the raw bundle via <Inline>useResources</Inline>.
      </P>
    </>
  );
}

export function CdnSection() {
  return (
    <>
      <P>
        The LexiSync CDN serves published catalogs from the edge. No auth is required for reads.
      </P>
      <Table
        headers={['URL', 'Use', 'Cache']}
        rows={[
          [
            `${CDN_BASE}/{projectId}/production/{lng}/{ns}`,
            'Apps (floating tag)',
            'max-age=0, must-revalidate',
          ],
          [
            `${CDN_BASE}/{projectId}/immutable/{hash}/{lng}/{ns}`,
            'Pinned builds',
            'immutable, 1 year',
          ],
          [`${API_BASE}/api/cdn/{projectId}/latest/{lng}/{ns}`, 'Dev / saveMissing', 'short TTL'],
        ]}
      />
      <H3>Custom domains</H3>
      <P>
        Point your hostname to this Vercel project. The middleware rewrites it to{' '}
        <Inline>/cdn/...</Inline>.
      </P>
      <Code>{`# Example
https://cdn.lexisync.app/{projectId}/production/en/common.json
# is rewritten to
https://lexisync.app/cdn/{projectId}/production/en/common`}</Code>
      <H3>Cache behaviour</H3>
      <Ul>
        <li>Publish revalidates the floating tag immediately.</li>
        <li>Immutable hashes stay cached for 1 year.</li>
        <li>Near-realtime hit counters are aggregated nightly.</li>
      </Ul>
    </>
  );
}

export function ApiSection() {
  return (
    <>
      <P>
        REST endpoints under <Inline>/api/v1</Inline>. Authenticate with either a session cookie or
        an API key in the <Inline>x-api-key</Inline> header.
      </P>
      <Table
        headers={['Method', 'Path', 'Notes']}
        rows={[
          ['GET', '/api/v1/me', 'Self + org + plan'],
          ['GET', '/api/v1/projects', 'List projects'],
          ['POST', '/api/v1/projects', 'Create project'],
          ['GET', '/api/v1/projects/{id}', 'Project detail'],
          ['GET', '/api/v1/projects/{id}/keys', 'List keys (paginated)'],
          ['POST', '/api/v1/projects/{id}/keys', 'Upsert key'],
          ['GET', '/api/v1/projects/{id}/translations', 'List translations'],
          ['POST', '/api/v1/projects/{id}/translations', 'Upsert translation'],
          ['GET', '/api/v1/projects/{id}/versions', 'List versions'],
          ['POST', '/api/v1/projects/{id}/versions', 'Publish'],
          ['GET', '/api/v1/openapi.json', 'OpenAPI 3.1 schema'],
        ]}
      />
      <H3>Publishing</H3>
      <Table
        headers={['Method', 'Path', 'Notes']}
        rows={[
          ['POST', '/api/publish', 'Publish / rollback / retry_outbox'],
          ['GET', '/api/publish?manifests=1', 'List publication manifests'],
          ['GET', '/api/publish?manifestId=', 'Manifest detail + entries'],
          ['GET', '/api/publish?compareA&compareB', 'Diff two manifests'],
          ['GET', '/api/history', 'Key revisions or quality issues'],
          ['POST', '/api/history', 'Restore a translation revision'],
        ]}
      />
    </>
  );
}

export function KeysSection() {
  return (
    <>
      <P>
        LexiSync ships two key types per organization and supports scoped credentials for fine
        access control.
      </P>
      <H3>Org keys</H3>
      <Table
        headers={['Key', 'Scope', 'Use']}
        rows={[
          ['sk_…', 'Full (legacy)', 'CLI / CI / server. Treat as a password.'],
          ['pub_…', 'read', 'Read-only API. Public distribution if needed.'],
        ]}
      />
      <H3>Scoped credentials</H3>
      <P>
        Create additional <Inline>sk_…</Inline> keys with a subset of scopes:
      </P>
      <Ul>
        <li>
          <Inline>read</Inline> — list, get, insights.
        </li>
        <li>
          <Inline>source:write</Inline> — upsert keys and source-language translations.
        </li>
        <li>
          <Inline>translation:write</Inline> — upsert non-source translations.
        </li>
        <li>
          <Inline>publish</Inline> — publish / rollback / retry outbox.
        </li>
      </Ul>
      <Code>{`# Create a scoped credential
curl -X POST -H "Cookie: $SESSION" \\
  -d '{"name":"ci-translate","scopes":["read","translation:write"]}' \\
  ${API_BASE}/api/org/keys

# Rotate the org secret
curl -X POST -H "Cookie: $SESSION" \\
  -d '{"action":"rotate","which":"secret"}' \\
  ${API_BASE}/api/org/keys`}</Code>
    </>
  );
}

export function AiSection() {
  return (
    <>
      <P>
        AI translate fills missing/empty targets via the Vercel AI Gateway. Manual translations are
        never overwritten.
      </P>
      <H3>Behaviour</H3>
      <Ul>
        <li>
          Targets filled only when missing or empty, or when source changed after a prior AI run.
        </li>
        <li>
          Targets with no <Inline>aiSourceHash</Inline> (manual) are always left alone.
        </li>
        <li>
          Each saved value stamps <Inline>aiSourceHash</Inline> + <Inline>origin=ai</Inline>.
        </li>
        <li>60-second cooldown between runs per (project, language).</li>
      </Ul>
      <H3>API</H3>
      <Code>{`POST /api/ai/translate
Content-Type: application/json
{ "projectId": "…", "languageCode": "de" }`}</Code>
      <P>
        Response includes <Inline>translated</Inline>, <Inline>remainingDirty</Inline>, and the next{' '}
        <Inline>cooldownUntil</Inline>. Set <Inline>AI_GATEWAY_API_KEY</Inline> in your environment
        to enable the AI translate feature.
      </P>
    </>
  );
}

export function PlansSection() {
  const pricing = isPricingEnabled();
  const free = PLANS.free;
  const pro = PLANS.pro;
  if (!pricing) {
    return (
      <P>
        LexiSync currently runs without plan pricing. Quotas and limits are enforced at the service
        level.
      </P>
    );
  }
  return (
    <Table
      headers={['Plan', 'Free', 'Pro']}
      rows={[
        ['Projects', String(free.maxProjects), 'Unlimited'],
        ['Keys', String(free.maxKeys), 'Unlimited'],
        ['Languages', String(free.maxLanguages), 'Unlimited'],
        ['Namespaces', String(free.maxNamespaces), 'Unlimited'],
        [
          'CDN / month',
          free.maxCdnReadsPerMonth.toLocaleString(),
          pro.maxCdnReadsPerMonth.toLocaleString(),
        ],
        ['Source words', '—', pro.maxSourceWords.toLocaleString()],
        ['AI translate', '—', 'GPT-4.1 nano'],
        ['Price', '€0', '€4.99 / mo'],
      ]}
    />
  );
}

export function BillingSection() {
  return (
    <>
      <P>Upgrade to Pro via Stripe Checkout. Manage cards and invoices in the Customer Portal.</P>
      <H3>Failure recovery</H3>
      <Ul>
        <li>Failed payment → grace window (default 7 days).</li>
        <li>After grace → entitlements revert to Free limits.</li>
        <li>Customer Portal lets you update cards or cancel.</li>
      </Ul>
      <Code>{`# Direct link to the portal
${API_BASE}/dashboard/billing → "Open Stripe billing portal"`}</Code>
    </>
  );
}

export function ErrorsSection() {
  return (
    <Table
      headers={['Status', 'Meaning']}
      rows={[
        ['200', 'OK'],
        ['400', 'Bad payload / invalid language code / unknown action'],
        ['401', 'Missing/invalid API key or session'],
        ['403', 'Plan limit, missing API scope, public key on write'],
        ['404', 'Unknown project, manifest, or endpoint'],
        ['409', 'Conflict — duplicate key on idempotency-key'],
        ['429', 'CDN rate, monthly quota, or AI cooldown'],
        ['500', 'Server error — retry with backoff'],
        ['502/503', 'Gateway / upstream — retry with backoff'],
      ]}
    />
  );
}

export function AutoTranslateSection() {
  return (
    <>
      <P>
        Phase 3 turns source changes into a cost-controlled translation pipeline. Defaults stay{' '}
        <Inline>off</Inline> until you enable auto-translate on a project.
      </P>
      <H3>What you get</H3>
      <Ul>
        <li>
          <strong>Translation memory</strong> — exact and normalized matches from approved history
          reduce provider calls.
        </li>
        <li>
          <strong>Glossary</strong> — required, preferred, and forbidden terms injected into every
          provider request.
        </li>
        <li>
          <strong>Style guide</strong> — tone, formality, capitalization, and UI rules.
        </li>
        <li>
          <strong>Jobs</strong> — durable segments via the outbox (retry + quarantine, no manual DB
          repair).
        </li>
        <li>
          <strong>Budgets</strong> — per-run and monthly org caps; Pro plan defaults apply when org
          fields are null.
        </li>
        <li>
          <strong>Provenance</strong> — every generated revision stores provider, model, source
          revision, TM match, confidence, and job ids.
        </li>
      </Ul>
      <H3>Dashboard</H3>
      <P>
        Open a project catalog → <Inline>Intelligence</Inline> tab (or{' '}
        <Inline>?tab=intelligence</Inline>). Configure policy, style, glossary, start fill-missing /
        refresh-stale jobs, cancel, retry quarantined items, and drain the outbox.
      </P>
      <H3>Policy (safe defaults)</H3>
      <Code>{`{
  "enabled": false,
  "onSourceWrite": "off",
  "modes": { "fillMissing": true, "refreshStale": false },
  "preferTranslationMemory": true,
  "writeMode": "fill",
  "maxKeysPerJob": 500
}`}</Code>
      <P>
        Set <Inline>onSourceWrite</Inline> to <Inline>enqueue</Inline> (or{' '}
        <Inline>enqueue_if_pro</Inline>) so new source revisions automatically create a job.
      </P>
      <H3>API</H3>
      <Code>{`# Start a translate job (API key with translation:write)
POST /api/v1/projects/{projectId}/jobs/translate
{ "type": "fill_missing", "languages": ["nl", "de"] }

# List / inspect
GET  /api/v1/projects/{projectId}/jobs
GET  /api/v1/projects/{projectId}/jobs/{jobId}

# Cancel or retry quarantined items
POST /api/v1/projects/{projectId}/jobs/{jobId}
{ "action": "cancel" | "retry_quarantined" }`}</Code>
      <P>
        Job segments run through outbox type <Inline>translate.segment</Inline>. Dashboard{' '}
        <Inline>Drain outbox</Inline> advances pending work without a separate worker process.
      </P>
      <H3>Write path</H3>
      <P>
        All values still go through <Inline>writeTranslationValue</Inline>. TM hits use{' '}
        <Inline>origin=memory</Inline>; provider hits use <Inline>origin=ai</Inline> with full
        provenance JSON on the revision.
      </P>
    </>
  );
}

export const SECTION_RENDERERS: Record<string, () => ReactNode> = {
  'get-started': StartSection,
  dashboard: DashboardSection,
  concepts: ConceptsSection,
  workflow: WorkflowSection,
  revisions: RevisionsSection,
  npm: NpmSection,
  cli: CliSection,
  i18next: I18nextSection,
  react: ReactSection,
  cdn: CdnSection,
  api: ApiSection,
  keys: KeysSection,
  ai: AiSection,
  'auto-translate': AutoTranslateSection,
  plans: PlansSection,
  billing: BillingSection,
  errors: ErrorsSection,
};
