'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

type Section = { id: string; label: string };

type Indicator = { top: number; left: number; width: number; ready: boolean };

/**
 * Sticky docs TOC with a single sliding underline + stable scroll-spy.
 * Avoids dual observers, font-weight layout thrash, and per-item scale toggles.
 */
export function DocsSidebar({ sections }: { sections: readonly Section[] }) {
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '');
  const [indicator, setIndicator] = useState<Indicator>({
    top: 0,
    left: 12,
    width: 0,
    ready: false,
  });

  const clickingRef = useRef(false);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(activeId);
  const linkRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const listRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const rafRef = useRef(0);

  activeRef.current = activeId;

  function measureIndicator(id: string) {
    const list = listRef.current;
    const link = linkRefs.current.get(id);
    if (!list || !link) return;

    const listRect = list.getBoundingClientRect();
    const label = link.querySelector<HTMLElement>('[data-toc-label]');
    const target = label ?? link;
    const targetRect = target.getBoundingClientRect();

    setIndicator({
      // 2px below the text baseline area
      top: targetRect.bottom - listRect.top + list.scrollTop + 2,
      left: targetRect.left - listRect.left + list.scrollLeft,
      width: targetRect.width,
      ready: true,
    });
  }

  // Keep underline glued to active link (resize / font load / nav scroll)
  useLayoutEffect(() => {
    measureIndicator(activeId);
  }, [activeId, sections]);

  useEffect(() => {
    const onResize = () => measureIndicator(activeRef.current);
    window.addEventListener('resize', onResize);
    const nav = navRef.current;
    nav?.addEventListener('scroll', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      nav?.removeEventListener('scroll', onResize);
    };
  }, []);

  // Stable scroll-spy: one rAF loop, heading past a fixed "read line"
  useEffect(() => {
    const ids = sections.map((s) => s.id);

    const pickActive = () => {
      if (clickingRef.current) return;

      const nodes = ids
        .map((id) => {
          const el = document.getElementById(id);
          return el ? { id, top: el.getBoundingClientRect().top } : null;
        })
        .filter((x): x is { id: string; top: number } => !!x);

      if (!nodes.length) return;

      // Read line ~ below sticky header
      const line = 112;
      let next = nodes[0].id;
      for (const n of nodes) {
        if (n.top <= line) next = n.id;
      }

      // Bottom of page → last section
      const doc = document.documentElement;
      if (window.scrollY + window.innerHeight >= doc.scrollHeight - 64) {
        next = ids[ids.length - 1];
      }

      if (next !== activeRef.current) {
        activeRef.current = next;
        setActiveId(next);
      }
    };

    const onScroll = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        pickActive();
      });
    };

    // Hash on load
    const hash = window.location.hash.slice(1);
    if (hash && ids.includes(hash)) {
      activeRef.current = hash;
      setActiveId(hash);
    } else {
      pickActive();
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, [sections]);

  // Soft keep-in-view for long TOCs — only when clipped, no smooth (avoids fight)
  useEffect(() => {
    const link = linkRefs.current.get(activeId);
    const nav = navRef.current;
    if (!link || !nav || clickingRef.current) return;

    const margin = 12;
    const linkTop = link.offsetTop;
    const linkBottom = linkTop + link.offsetHeight;
    const viewTop = nav.scrollTop;
    const viewBottom = viewTop + nav.clientHeight;

    if (linkTop < viewTop + margin) {
      nav.scrollTop = Math.max(0, linkTop - margin);
    } else if (linkBottom > viewBottom - margin) {
      nav.scrollTop = linkBottom - nav.clientHeight + margin;
    }
  }, [activeId]);

  function onNavClick(id: string) {
    clickingRef.current = true;
    activeRef.current = id;
    setActiveId(id);
    // measure immediately so underline jumps with click, then CSS eases
    requestAnimationFrame(() => measureIndicator(id));

    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    clickTimerRef.current = setTimeout(() => {
      clickingRef.current = false;
    }, 900);
  }

  return (
    <aside className="hidden w-56 shrink-0 lg:block">
      {/*
        Aside must stretch to the full flex row height (do NOT use self-start).
        Sticky is constrained by its parent box — a short parent = TOC scrolls away.
      */}
      <nav
        ref={navRef}
        className="sticky top-24 z-10 max-h-[calc(100vh-7rem)] overflow-y-auto overscroll-contain pr-1 text-sm"
        aria-label="On this page"
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-3 px-3">
          Contents
        </p>

        <div ref={listRef} className="relative">
          {/* Single sliding underline — text-width, soft */}
          <span
            aria-hidden
            className="pointer-events-none absolute z-10 h-px rounded-full bg-sky-600/35"
            style={{
              top: indicator.top,
              left: indicator.left,
              width: indicator.width,
              opacity: indicator.ready ? 1 : 0,
              transform: 'translateZ(0)',
              transition: indicator.ready
                ? 'top 220ms cubic-bezier(0.22, 1, 0.36, 1), width 220ms cubic-bezier(0.22, 1, 0.36, 1), left 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease'
                : 'none',
              willChange: 'top, width, left',
            }}
          />

          <ul className="space-y-0.5">
            {sections.map((s) => {
              const active = s.id === activeId;
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    ref={(el) => {
                      if (el) linkRefs.current.set(s.id, el);
                      else linkRefs.current.delete(s.id);
                    }}
                    onClick={() => onNavClick(s.id)}
                    aria-current={active ? 'location' : undefined}
                    className={[
                      'block py-1.5 px-3 text-[13px] leading-snug tracking-tight',
                      'transition-colors duration-200 ease-out',
                      active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800',
                    ].join(' ')}
                  >
                    <span data-toc-label className="inline-block">
                      {s.label}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </aside>
  );
}
