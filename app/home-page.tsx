'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { AuthNav, AuthPrimaryCta } from '@/components/auth-nav';
import { docsSiteUrl } from '@/lib/docs-redirects';

/**
 * Marketing home — light canvas shared with dashboard, editorial layout
 * (less generic dark SaaS hero).
 */
export default function HomePage() {
  const { t } = useTranslation('marketing');

  const features = [
    {
      n: '01',
      title: t('feature.cli.title', { defaultValue: 'CLI in the loop' }),
      desc: t('feature.cli.desc', {
        defaultValue: 'sync / publish from CI. Same mental model as your repo.',
      }),
    },
    {
      n: '02',
      title: t('feature.ns.title', { defaultValue: 'Namespaces' }),
      desc: t('feature.ns.desc', { defaultValue: 'common, auth, settings — not one giant blob.' }),
    },
    {
      n: '03',
      title: t('feature.api.title', { defaultValue: 'Runtime or build' }),
      desc: t('feature.api.desc', {
        defaultValue: 'Pull JSON by project, language, namespace. Edge-cached when published.',
      }),
    },
    {
      n: '04',
      title: t('feature.cdn.title', { defaultValue: 'Tags & rollbacks' }),
      desc: t('feature.cdn.desc', {
        defaultValue: 'production / staging freezes you can restore without rewriting the editor.',
      }),
    },
  ];

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--lx-canvas)] text-[var(--lx-ink)]">
      <div className="pointer-events-none absolute inset-0 lx-grain" aria-hidden />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] lx-grid-fade"
        aria-hidden
      />

      {/* ink wash accent */}
      <div
        className="pointer-events-none absolute -right-24 top-24 h-72 w-72 rounded-full bg-sky-400/20 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -left-16 top-[28rem] h-56 w-56 rounded-full bg-amber-300/25 blur-3xl"
        aria-hidden
      />

      <header className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lx-ink)] text-xs font-bold tracking-tight text-[var(--lx-canvas)] shadow-sm">
            LX
          </span>
          <span className="truncate text-lg font-semibold tracking-tight">
            {t('brand', { defaultValue: 'LexiSync' })}
          </span>
        </div>
        <nav className="flex max-w-full flex-wrap items-center justify-end gap-2 text-sm text-slate-600 dark:text-slate-300 sm:gap-4">
          <LanguageSwitcher variant="light" />
          <Link
            href={docsSiteUrl()}
            className="hidden hover:text-slate-900 dark:hover:text-lx-ink sm:inline"
          >
            {t('nav.docs', { defaultValue: 'Docs' })}
          </Link>
          <AuthNav variant="light" />
        </nav>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6 sm:pb-28 sm:pt-16">
        <div className="grid items-end gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <p className="mb-4 font-mono text-[11px] uppercase tracking-[0.22em] text-sky-700 dark:text-sky-300 sm:text-xs">
              {t('eyebrow', { defaultValue: 'Translation ops for product teams' })}
            </p>
            <h1 className="max-w-xl text-[2.35rem] font-semibold leading-[1.08] tracking-tight text-slate-900 dark:text-lx-ink sm:text-5xl md:text-[3.35rem]">
              {t('headline', { defaultValue: 'Locales that ship with your code.' })}
              {t('headlineAccent', { defaultValue: '' }) ? (
                <span className="text-slate-500 dark:text-slate-400">
                  {t('headlineAccent', { defaultValue: '' })}
                </span>
              ) : null}
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
              {t('subhead', {
                defaultValue:
                  'One working copy. Versioned CDN freezes. CLI + dashboard for the strings that still need humans — without the sprawl of half-synced JSON files.',
              })}
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <AuthPrimaryCta
                variant="light"
                className="!rounded-full !bg-[var(--lx-ink)] !px-6 !py-3 !text-[var(--lx-canvas)] hover:!bg-slate-800"
              >
                <span className="inline-flex items-center gap-2">
                  {t('cta.start', { defaultValue: 'Start free' })}{' '}
                  <ArrowRight size={17} className="shrink-0 opacity-80" />
                </span>
              </AuthPrimaryCta>
              <Link
                href={docsSiteUrl()}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-300/90 dark:border-lx-line-strong bg-[var(--lx-surface)] px-5 py-3 text-sm font-medium text-slate-800 dark:text-lx-ink shadow-sm hover:border-slate-400"
              >
                {t('cta.docs', { defaultValue: 'Documentation' })}
              </Link>
            </div>
            <p className="mt-5 font-mono text-xs text-slate-600 dark:text-slate-300 sm:text-[13px]">
              {t('freeNote', { defaultValue: 'Free: 1 project · 500 keys · CDN + CLI. No card.' })}
            </p>
          </div>

          {/* Abstract panel — locale map feel */}
          <div className="lg:col-span-5">
            <div className="relative overflow-hidden rounded-3xl border border-[var(--lx-line)] bg-[var(--lx-surface)] p-6 shadow-[0_24px_60px_-28px_rgb(15_23_42/0.35)] sm:p-8">
              <div
                className="absolute -right-8 -top-8 h-32 w-32 rounded-full border border-sky-200/80"
                aria-hidden
              />
              <div className="absolute bottom-6 left-6 font-mono text-[10px] uppercase tracking-widest text-slate-600 dark:text-slate-300">
                en → nl · de · fr
              </div>
              <p className="font-mono text-[11px] text-sky-800/80">
                {t('strip.line', { defaultValue: 'Working copy → translate → publish → CDN' })}
              </p>
              <ul className="mt-8 space-y-4">
                {[
                  { k: 'nav.signIn', v: 'Inloggen' },
                  { k: 'cta.publish', v: 'Publiceren' },
                  { k: 'status.live', v: 'Live op CDN' },
                ].map((row) => (
                  <li
                    key={row.k}
                    className="flex items-baseline justify-between gap-4 border-b border-dashed border-slate-200 dark:border-lx-line pb-3 last:border-0"
                  >
                    <code className="text-xs text-slate-500 dark:text-slate-400">{row.k}</code>
                    <span className="text-sm font-medium tracking-tight text-slate-900 dark:text-lx-ink">
                      {row.v}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-10 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  production · frozen
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Process strip */}
        <section className="mt-20 border-y border-[var(--lx-line)] py-10 sm:mt-28">
          <p className="mb-8 max-w-2xl text-sm font-medium uppercase tracking-[0.18em] text-slate-600 dark:text-slate-300">
            {t('proof.title', { defaultValue: 'Built for the path you already use' })}
          </p>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((f) => (
              <div key={f.n} className="min-w-0">
                <p className="font-mono text-xs text-sky-700 dark:text-sky-300">{f.n}</p>
                <h3 className="mt-2 text-base font-semibold tracking-tight text-slate-900 dark:text-lx-ink">
                  {f.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {f.desc}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-10 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
            {t('proof.body', {
              defaultValue:
                'Developers push source. Product fills targets. Apps pin a version. When something breaks, restore the last good freeze.',
            })}
          </p>
        </section>

        <footer className="mt-16 flex flex-col gap-4 border-t border-[var(--lx-line)] pt-8 text-sm text-slate-600 dark:text-slate-300 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-md">
            {t('footer.tagline', {
              defaultValue: 'LexiSync — translation infrastructure without the ceremony.',
            })}
          </p>
          <div className="flex flex-wrap gap-4">
            <Link href={docsSiteUrl()} className="hover:text-slate-800 dark:hover:text-lx-ink">
              {t('nav.docs', { defaultValue: 'Docs' })}
            </Link>
            <Link href="/login" className="hover:text-slate-800 dark:hover:text-lx-ink">
              {t('nav.signIn', { defaultValue: 'Sign in' })}
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
