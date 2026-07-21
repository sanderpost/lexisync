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
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="max-w-6xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-xl">
          <span className="w-9 h-9 rounded-lg bg-sky-500 flex items-center justify-center text-sm">LX</span>
          {t('brand')}
        </div>
        <nav className="flex items-center gap-6 text-sm text-slate-300">
          <LanguageSwitcher variant="dark" />
          <Link href="/docs" className="hover:text-white">
            {t('nav.docs')}
          </Link>
          {pricing && (
            <Link href="/pricing" className="hover:text-white">
              {t('nav.pricing')}
            </Link>
          )}
          <Link href="/login" className="hover:text-white">
            {t('nav.signIn')}
          </Link>
          <Link
            href="/login?returnTo=/onboarding/1"
            className="bg-sky-500 hover:bg-sky-400 text-white px-4 py-2 rounded-lg font-medium"
          >
            {t('nav.getStarted')}
          </Link>
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-6 pt-16 pb-24">
        <div className="max-w-3xl">
          <p className="text-sky-400 font-medium mb-4">{t('eyebrow')}</p>
          <h1 className="text-5xl md:text-6xl font-bold tracking-tight leading-tight mb-6">
            {t('headline')}
            <span className="text-slate-400">{t('headlineAccent')}</span>
          </h1>
          <p className="text-lg text-slate-400 mb-10 leading-relaxed">{t('subhead')}</p>
          <div className="flex flex-wrap gap-4">
            <Link
              href="/login?returnTo=/onboarding/1"
              className="inline-flex items-center gap-2 bg-sky-500 hover:bg-sky-400 px-6 py-3 rounded-xl font-semibold"
            >
              {t('cta.start')} <ArrowRight size={18} />
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 border border-slate-700 hover:border-slate-500 px-6 py-3 rounded-xl text-slate-200"
            >
              {t('cta.docs')}
            </Link>
          </div>
          <p className="mt-6 text-sm text-slate-500">{t('freeNote')}</p>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mt-20">
          {features.map((f) => (
            <div key={f.title} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
              <div className="mb-3">{f.icon}</div>
              <h3 className="font-semibold text-lg mb-2">{f.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
