import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MarketingShell } from '@/components/marketing-shell';
import { DocsSidebar } from '@/components/docs-sidebar';
import { getDocSection, getVisibleDocSections, DOC_SECTIONS, type DocSectionId } from '@/lib/docs';
import { SECTION_RENDERERS } from '@/components/docs/sections';
import { isPricingEnabled } from '@/lib/features';

type Params = { slug: string };

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams(): Params[] {
  return getVisibleDocSections().map((s) => ({ slug: s.slug }));
}

export function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  return params.then(({ slug }) => {
    const section = getDocSection(slug);
    if (!section || (section.requiresPricing && !isPricingEnabled())) {
      return {
        title: 'Not found · LexiSync',
        robots: { index: false, follow: false },
      };
    }
    const canonical = `/docs/${section.slug}`;
    return {
      title: `${section.label} · LexiSync docs`,
      description: section.description,
      robots: { index: true, follow: true },
      alternates: { canonical },
      openGraph: {
        title: `${section.label} · LexiSync docs`,
        description: section.description,
        url: canonical,
        type: 'article',
      },
    };
  });
}

export default async function DocSlugPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const section = getDocSection(slug);
  if (!section || (section.requiresPricing && !isPricingEnabled())) {
    notFound();
  }
  const Renderer = SECTION_RENDERERS[section.slug];
  if (!Renderer) notFound();

  const sidebar = DOC_SECTIONS.filter(
    (s) => !s.requiresPricing || isPricingEnabled()
  ).map((s) => ({ id: s.slug, label: s.label }));

  const idx = DOC_SECTIONS.findIndex((s) => s.slug === section.slug);
  const prev = DOC_SECTIONS[idx - 1];
  const next = DOC_SECTIONS[idx + 1];

  return (
    <MarketingShell active="docs" wide>
      <div className="flex items-start gap-10">
        <DocsSidebar sections={sidebar as { id: DocSectionId; label: string }[]} />

        <article className="min-w-0 max-w-3xl flex-1 pb-24">
          <nav aria-label="Breadcrumb" className="mb-4 text-sm text-slate-500">
            <Link href="/docs" className="hover:text-sky-700">
              Docs
            </Link>
            <span className="mx-2 opacity-50">/</span>
            <span className="text-slate-700">{section.label}</span>
          </nav>

          <header className="mb-10">
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-slate-900 md:text-5xl">
              {section.title}
            </h1>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate-600">
              {section.description}
            </p>
          </header>

          <div className="prose-lexisync">
            <Renderer />
          </div>

          <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6 text-sm">
            <div className="flex gap-6">
              {prev && (
                <Link
                  href={`/docs/${prev.slug}`}
                  className="group"
                  rel="prev"
                >
                  <span className="text-xs uppercase tracking-wide text-slate-400">Previous</span>
                  <p className="font-semibold text-slate-800 group-hover:text-sky-700">
                    ← {prev.label}
                  </p>
                </Link>
              )}
              {next && (
                <Link href={`/docs/${next.slug}`} className="group" rel="next">
                  <span className="text-xs uppercase tracking-wide text-slate-400">Next</span>
                  <p className="font-semibold text-slate-800 group-hover:text-sky-700">
                    {next.label} →
                  </p>
                </Link>
              )}
            </div>
            <Link
              href="/docs"
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:border-slate-400"
            >
              All topics
            </Link>
          </footer>
        </article>
      </div>
    </MarketingShell>
  );
}
