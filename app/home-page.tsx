'use client';

import Link from 'next/link';
import { ArrowRight, Cloud, GitBranch, Languages, Zap } from 'lucide-react';
import { LanguageSwitcher, useAppT, usePricingEnabled } from '@/components/i18n-provider';

export default function HomePage() {
  const t = useAppT();
  const pricing = usePricingEnabled();

  const features = [
    { icon: <GitBranch className="text-sky-400" />, title: t('feature.cli.title'), desc: t('feature.cli.desc') },
    { icon: <Languages className="text-emerald-400" />, title: t('feature.ns.title'), desc: t('feature.ns.desc') },
    { icon: <Zap className="text-amber-400" />, title: t('feature.api.title'), desc: t('feature.api.desc') },
    { icon: <Cloud className="text-violet-400" />, title: t('feature.cdn.title'), desc: t('feature.cdn.desc') },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-950 text-white">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-6">
        <div className="flex min-w-0 items-center gap-2 text-lg font-bold sm:text-xl">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500 text-sm sm:h-9 sm:w-9">
            LX
          </span>
          <span className="truncate">{t('brand')}</span>
        </div>
        <nav className="flex max-w-full flex-wrap items-center justify-end gap-2 text-sm text-slate-300 sm:gap-4">
          <LanguageSwitcher variant="dark" />
          <Link href="/docs" className="hidden hover:text-white sm:inline">
            {t('nav.docs')}
          </Link>
          {pricing && (
            <Link href="/pricing" className="hidden hover:text-white sm:inline">
              {t('nav.pricing')}
            </Link>
          )}
          <Link href="/login" className="hover:text-white">
            {t('nav.signIn')}
          </Link>
          <Link
            href="/login?returnTo=/onboarding/1"
            className="whitespace-nowrap rounded-lg bg-sky-500 px-3 py-1.5 font-medium text-white hover:bg-sky-400 sm:px-4 sm:py-2"
          >
            {t('nav.getStarted')}
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-16">
        <div className="max-w-3xl">
          <p className="mb-3 text-sm font-medium text-sky-400 sm:mb-4 sm:text-base">{t('eyebrow')}</p>
          <h1 className="mb-4 text-3xl font-bold leading-tight tracking-tight sm:mb-6 sm:text-5xl md:text-6xl">
            {t('headline')}
            <span className="text-slate-400">{t('headlineAccent')}</span>
          </h1>
          <p className="mb-8 text-base leading-relaxed text-slate-400 sm:mb-10 sm:text-lg">{t('subhead')}</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
            <Link
              href="/login?returnTo=/onboarding/1"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 font-semibold hover:bg-sky-400 sm:px-6"
            >
              {t('cta.start')} <ArrowRight size={18} className="shrink-0" />
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-5 py-3 text-slate-200 hover:border-slate-500 sm:px-6"
            >
              {t('cta.docs')}
            </Link>
          </div>
          <p className="mt-5 text-sm text-slate-500 sm:mt-6">{t('freeNote')}</p>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-4 sm:mt-20 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 sm:p-6">
              <div className="mb-3">{f.icon}</div>
              <h3 className="mb-2 text-base font-semibold sm:text-lg">{f.title}</h3>
              <p className="text-sm leading-relaxed text-slate-400">{f.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
