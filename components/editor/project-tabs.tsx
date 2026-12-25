'use client';

import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PROJECT_TABS, projectTabHref, type ProjectTab } from '@/lib/editor-v2/project-routes';
import { useEditorT } from './use-editor-t';

const TAB_GAP_PX = 4;
const MORE_DIVIDER_PX = 10;

/**
 * Pure overflow calculator: returns how many leading tabs fit in `containerWidth`
 * without clipping or wrapping. Falls back to showing all tabs when unmeasured
 * (SSR / JSDOM where widths are 0).
 */
export function computeVisibleTabCount(
  containerWidth: number,
  tabWidths: readonly number[],
  moreWidth: number,
  gap = TAB_GAP_PX,
): number {
  const n = tabWidths.length;
  if (n === 0 || containerWidth <= 0 || tabWidths.every((w) => w <= 0)) {
    return n;
  }

  let total = 0;
  for (let i = 0; i < n; i++) {
    total += (i > 0 ? gap : 0) + tabWidths[i];
  }
  if (total <= containerWidth) {
    return n;
  }

  const reserve = Math.max(moreWidth, 64) + MORE_DIVIDER_PX + gap;
  let used = 0;
  let count = 0;
  for (let i = 0; i < n - 1; i++) {
    const next = used + (i > 0 ? gap : 0) + tabWidths[i];
    if (next + reserve <= containerWidth) {
      used = next;
      count = i + 1;
    } else {
      break;
    }
  }
  return count;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * NAV-03: GitHub-style single-row project tab bar with responsive More/Meer overflow.
 */
export function ProjectTabsNav({
  projectId,
  active,
}: {
  projectId: string;
  active: ProjectTab | null;
}) {
  const t = useEditorT();
  const navRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const measureTabRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const measureMoreRef = useRef<HTMLSpanElement>(null);

  const [visibleCount, setVisibleCount] = useState<number>(PROJECT_TABS.length);
  const [moreOpen, setMoreOpen] = useState(false);

  // Re-measure whenever the container resizes or the locale/labels change.
  const tabLabelsKey =
    PROJECT_TABS.map((tab) => t(`projectTabs.${tab}`)).join('|') + '|' + t('projectTabsMore');

  useIsomorphicLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const recalc = () => {
      const containerWidth = nav.clientWidth;
      const widths = PROJECT_TABS.map((_, i) => measureTabRefs.current[i]?.offsetWidth ?? 0);
      const moreWidth = measureMoreRef.current?.offsetWidth ?? 0;
      const next = computeVisibleTabCount(containerWidth, widths, moreWidth);
      setVisibleCount((prev) => (prev === next ? prev : next));
    };

    recalc();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => recalc());
    ro.observe(nav);
    return () => ro.disconnect();
  }, [tabLabelsKey]);

  // Close the overflow menu when all tabs become visible again.
  useEffect(() => {
    if (visibleCount >= PROJECT_TABS.length && moreOpen) {
      setMoreOpen(false);
    }
  }, [visibleCount, moreOpen]);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const visibleTabs = PROJECT_TABS.slice(0, visibleCount);
  const overflowTabs = PROJECT_TABS.slice(visibleCount);
  const activeInOverflow = active !== null && overflowTabs.includes(active);

  return (
    <nav
      ref={navRef}
      aria-label={t('projectTabsLabel')}
      data-testid="project-tabs"
      className="relative flex h-full min-w-0 flex-1 items-stretch"
    >
      {/* Hidden measurement strip for jitter-free overflow calculation */}
      <div
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 flex h-0 items-center gap-1 overflow-hidden whitespace-nowrap text-sm"
      >
        {PROJECT_TABS.map((tab, i) => (
          <span
            key={tab}
            ref={(el) => {
              measureTabRefs.current[i] = el;
            }}
            className="shrink-0 whitespace-nowrap px-2.5 font-semibold"
          >
            {t(`projectTabs.${tab}`)}
          </span>
        ))}
        <span
          ref={measureMoreRef}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 font-semibold"
        >
          {t('projectTabsMore')}
          <ChevronDown size={14} />
        </span>
      </div>

      <ul className="flex h-full min-w-0 items-stretch gap-1">
        {visibleTabs.map((tab) => {
          const isActive = tab === active;
          return (
            <li key={tab} className="flex h-full shrink-0 items-stretch">
              <Link
                href={projectTabHref(projectId, tab)}
                aria-current={isActive ? 'page' : undefined}
                data-testid={`project-tab-link-${tab}`}
                className={`relative inline-flex h-full shrink-0 items-center whitespace-nowrap px-1 text-sm transition-colors ${
                  isActive
                    ? 'font-semibold text-lx-ink'
                    : 'font-medium text-slate-600 hover:text-lx-ink dark:text-slate-300 dark:hover:text-lx-ink'
                }`}
              >
                <span className="rounded-md px-1.5 py-1 transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover">
                  {t(`projectTabs.${tab}`)}
                </span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-lx-accent"
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      {overflowTabs.length > 0 && (
        <div ref={moreRef} className="relative flex h-full shrink-0 items-stretch">
          <span aria-hidden="true" className="mx-1 my-2 w-px shrink-0 bg-lx-line" />
          <button
            type="button"
            data-testid="project-tabs-more"
            data-active={activeInOverflow ? 'true' : undefined}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label={t('projectTabsMoreLabel')}
            onClick={() => setMoreOpen((open) => !open)}
            className={`relative inline-flex h-full shrink-0 items-center whitespace-nowrap px-1 text-sm transition-colors ${
              activeInOverflow
                ? 'font-semibold text-lx-ink'
                : 'font-medium text-slate-600 hover:text-lx-ink dark:text-slate-300 dark:hover:text-lx-ink'
            }`}
          >
            <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover">
              <span>{t('projectTabsMore')}</span>
              <ChevronDown
                size={14}
                aria-hidden="true"
                className={`shrink-0 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
              />
            </span>
            {activeInOverflow && (
              <span
                aria-hidden="true"
                className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-lx-accent"
              />
            )}
          </button>

          {moreOpen && (
            <div
              role="menu"
              data-testid="project-tabs-more-menu"
              aria-label={t('projectTabsMoreLabel')}
              className="absolute left-0 top-full z-50 mt-1 min-w-[11rem] rounded-lg border border-lx-line bg-white p-1 shadow-lg dark:bg-lx-surface"
            >
              {overflowTabs.map((tab) => {
                const isActive = tab === active;
                return (
                  <Link
                    key={tab}
                    role="menuitem"
                    href={projectTabHref(projectId, tab)}
                    aria-current={isActive ? 'page' : undefined}
                    data-testid={`project-tab-link-${tab}`}
                    onClick={() => setMoreOpen(false)}
                    className={`flex items-center justify-between whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                      isActive
                        ? 'bg-slate-100 font-semibold text-lx-accent-text dark:bg-lx-surface-hover'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-lx-ink dark:text-slate-200 dark:hover:bg-lx-surface-hover'
                    }`}
                  >
                    <span>{t(`projectTabs.${tab}`)}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lx-accent"
                      />
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

/**
 * UI-08: single source of truth for the project tab bar container so the tabs sit at
 * pixel-identical left padding, height, border and spacing on every project route
 * (Translations editor and Quality / Intelligence / Releases / CDN & audit / Settings / Import / Memory).
 */
export const PROJECT_TAB_BAR_CLASS =
  'flex h-10 min-w-0 shrink-0 items-center gap-2 border-b border-lx-line bg-white px-3 text-sm sm:px-4 dark:bg-lx-surface';
export const PROJECT_TAB_BAR_NAV_CLASS = 'flex h-full min-w-0 flex-1 items-stretch';

/**
 * Shared project tab bar: tabs on the left (with More/Meer overflow), optional right-side
 * actions slot (used by the Translations editor controls).
 */
export function ProjectTabBar({
  projectId,
  active,
  actions,
  testId = 'project-tab-header',
}: {
  projectId: string;
  active: ProjectTab | null;
  actions?: ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} data-project-tab-bar="" className={PROJECT_TAB_BAR_CLASS}>
      <div data-testid={testId + '-nav'} className={PROJECT_TAB_BAR_NAV_CLASS}>
        <ProjectTabsNav projectId={projectId} active={active} />
      </div>
      {actions}
    </div>
  );
}

/**
 * Full-width single-row project tab header rendered directly below the top navbar
 * on project pages (Quality, Intelligence, Releases, CDN & audit, Settings, Import, Memory).
 */
export function ProjectTabHeader({
  projectId,
  active,
  children,
}: {
  projectId: string;
  projectName?: string;
  active: ProjectTab | null;
  children?: ReactNode;
}) {
  return <ProjectTabBar projectId={projectId} active={active} actions={children} />;
}
