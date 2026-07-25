import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingShell } from '@/components/marketing-shell';
import { DOC_SECTIONS, DOC_GROUPS, getVisibleDocSections } from '@/lib/docs';

/** Overview — index page; per-section pages live under /docs/[slug]. */
export const metadata: Metadata = {
  title: 'Documentation · LexiSync',
  description:
    'Developer guide for LexiSync: dashboard, npm CLI, i18next backend, React SDK, CDN (cdn.lexisync.app), and HTTP API.',
  robots: { index: true, follow: true },
  alternates: { canonical: '/docs' },
  openGraph: {
    title: 'Documentation · LexiSync',
    description: 'Developer guide for LexiSync SaaS: npm, CDN, i18next, React SDK, and API.',
    url: '/docs',
    type: 'website',
  },
};

export default function DocsIndexPage() {
  const visible = getVisibleDocSections();
  const groups = DOC_GROUPS.map((g) => ({
    ...g,
    items: visible.filter((s) => s.group === g.id),
  })).filter((g) => g.items.length > 0);

  return (
    <MarketingShell active="docs" wide>
      <article className="min-w-0 max-w-3xl flex-1 pb-24">
        <header className="mb-12">
          <p className="mb-2 text-sm font-medium text-sky-600">Documentation</p>
          <h1 className="mb-4 text-4xl font-bold leading-tight tracking-tight text-slate-900 md:text-5xl">
            Build with LexiSync
          </h1>
          <p className="max-w-2xl text-lg leading-relaxed text-slate-600">
            Cloud translation management for product teams. Sync keys from your repo, edit in the
            dashboard, publish immutable CDN versions, and load strings with{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
              lexisync
            </code>{' '}
            or{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
              lexisync-react
            </code>
            .
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/login?returnTo=/onboarding/1"
              className="inline-flex items-center rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500"
            >
              Open dashboard
            </Link>
            <Link
              href="/docs/get-started"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:border-slate-400"
            >
              Get started
            </Link>
            <a
              href="https://lexisync.app/api/v1"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:border-slate-400"
              target="_blank"
              rel="noreferrer"
            >
              API discovery
            </a>
          </div>
        </header>

        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { t: 'Dashboard', d: 'Projects, editor, publish, billing' },
            { t: 'npm CLI + backend', d: 'sync · pull · publish · i18next' },
            { t: 'CDN', d: 'Versioned JSON, no auth, edge-cache' },
          ].map((c) => (
            <div
              key={c.t}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <p className="text-sm font-semibold text-slate-900">{c.t}</p>
              <p className="mt-1 text-xs text-slate-500">{c.d}</p>
            </div>
          ))}
        </div>

        <section className="mt-14 space-y-10">
          {groups.map((g) => (
            <div key={g.id}>
              <h2 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                {g.label}
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {g.items.map((s) => (
                  <li key={s.slug}>
                    <Link
                      href={`/docs/${s.slug}`}
                      className="group block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-sky-300 hover:bg-sky-50/40"
                    >
                      <p className="font-semibold text-slate-900 group-hover:text-sky-700">
                        {s.label}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">{s.description}</p>
                      <p className="mt-3 font-mono text-xs text-slate-400 transition-colors group-hover:text-sky-600">
                        /docs/{s.slug} →
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <aside className="mt-16 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-sm leading-relaxed text-slate-600">
          <p className="mb-1 font-semibold text-slate-900">Looking for the API reference?</p>
          Each topic page contains the relevant HTTP calls, with copy-pasteable curl examples.
          The full OpenAPI schema is served at{' '}
          <a
            className="text-sky-600 underline"
            href="https://lexisync.app/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
          >
            /api/v1/openapi.json
          </a>
          .
        </aside>
      </article>
    </MarketingShell>
  );
}
