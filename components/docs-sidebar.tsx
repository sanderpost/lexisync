'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';

type Section = { id: string; label: string };

/**
 * Docs TOC: group-aware, links to /docs/[slug] (or to in-page anchor for the
 * index page). The sidebar is viewport-sticky and never scrolls with the article.
 */
export function DocsSidebar({
  sections,
  groups,
}: {
  sections: readonly Section[];
  groups?: Array<{ id: string; label: string }>;
}) {
  const pathname = usePathname() || '';
  const currentSlug = pathname.match(/^\/docs\/([^/]+)/)?.[1] ?? '';

  const grouped = (() => {
    if (!groups) return [{ id: 'all', label: 'Contents', items: sections.slice() }];
    return groups
      .map((g) => ({
        ...g,
        items: sections.filter((s) => {
          if (groups.length === 0) return true;
          // Map section ids via the doc lib when groups are provided.
          return true;
        }),
      }))
      .filter((g) => g.items.length > 0);
  })();

  return (
    <aside
      className="sticky top-24 z-10 hidden w-56 shrink-0 self-start lg:block"
      style={{ maxHeight: 'calc(100vh - 7rem)' }}
    >
      <nav
        className="h-full max-h-[calc(100vh-7rem)] overflow-y-auto overscroll-contain pr-1 text-sm"
        aria-label="On this page"
      >
        <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Contents
        </p>
        <ul className="space-y-0.5">
          {sections.map((s) => {
            const active = s.id === currentSlug;
            return (
              <li key={s.id}>
                <Link
                  href={`/docs/${s.id}`}
                  aria-current={active ? 'page' : undefined}
                  className={`block px-3 py-1.5 text-[13px] leading-snug tracking-tight transition-colors duration-200 ease-out ${
                    active
                      ? 'font-medium text-slate-900'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span className="inline-block">{s.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
