import Link from 'next/link';
import { ArrowRight, Cloud, GitBranch, Languages, Zap } from 'lucide-react';
import { isPricingEnabled } from '@/lib/features';

export default function HomePage() {
  const pricing = isPricingEnabled();

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="max-w-6xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-xl">
          <span className="w-9 h-9 rounded-lg bg-sky-500 flex items-center justify-center text-sm">LX</span>
          LexiSync
        </div>
        <nav className="flex items-center gap-6 text-sm text-slate-300">
          <Link href="/docs" className="hover:text-white">
            Docs
          </Link>
          {pricing && (
            <Link href="/pricing" className="hover:text-white">
              Pricing
            </Link>
          )}
          <Link href="/login" className="hover:text-white">
            Sign in
          </Link>
          <Link
            href="/login?returnTo=/onboarding/1"
            className="bg-sky-500 hover:bg-sky-400 text-white px-4 py-2 rounded-lg font-medium"
          >
            Get started
          </Link>
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-6 pt-16 pb-24">
        <div className="max-w-3xl">
          <p className="text-sky-400 font-medium mb-4">Translation infrastructure</p>
          <h1 className="text-5xl md:text-6xl font-bold tracking-tight leading-tight mb-6">
            Sync locales like code.
            <span className="text-slate-400"> Ship in every language.</span>
          </h1>
          <p className="text-lg text-slate-400 mb-10 leading-relaxed">
            LexiSync is a lean translation management platform: namespaces, keys, REST API, and a CLI
            that pushes your JSON locale files to the cloud — built for teams who outgrew scattered
            <code className="text-slate-300"> en.json </code> files.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link
              href="/login?returnTo=/onboarding/1"
              className="inline-flex items-center gap-2 bg-sky-500 hover:bg-sky-400 px-6 py-3 rounded-xl font-semibold"
            >
              Start free <ArrowRight size={18} />
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 border border-slate-700 hover:border-slate-500 px-6 py-3 rounded-xl text-slate-200"
            >
              Read the docs
            </Link>
          </div>
          <p className="mt-6 text-sm text-slate-500">
            Free tier: 1 project, 500 keys, CDN + CLI — no card required.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mt-20">
          <Feature icon={<GitBranch className="text-sky-400" />} title="CLI sync" desc="Push/pull locale JSON from CI or your laptop in one command." />
          <Feature icon={<Languages className="text-emerald-400" />} title="Namespaces & keys" desc="Organize strings by product area — same mental model as i18next." />
          <Feature icon={<Zap className="text-amber-400" />} title="Fast API" desc="Fetch translations by project, namespace, and language for runtime or build." />
          <Feature icon={<Cloud className="text-violet-400" />} title="Hosted CDN" desc="Published versions with long-cache URLs; working copy on latest." />
        </div>
      </main>
    </div>
  );
}

function Feature({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
      <div className="mb-3">{icon}</div>
      <h3 className="font-semibold text-lg mb-2">{title}</h3>
      <p className="text-sm text-slate-400 leading-relaxed">{desc}</p>
    </div>
  );
}
