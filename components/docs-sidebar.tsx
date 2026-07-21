'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Section = { id: string; label: string };

/**
 * Sticky docs TOC with scroll-spy.
 * Active item gets a minimalist underline that tracks the section in view.
 */
export function DocsSidebar({ sections }: { sections: readonly Section[] }) {
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '');
  const clickingRef = useRef(false);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const navRef = useRef<HTMLElement>(null);

  const setActive = useCallback((id: string) => {
    setActiveId((prev) => (prev === id ? prev : id));
  }, []);

  useEffect(() => {
    const ids = sections.map((s) => s.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);

    if (!elements.length) return;

    // rootMargin top ~ sticky header offset; bottom so section activates early
    const observer = new IntersectionObserver(
      (entries) => {
        if (clickingRef.current) return;

        // Prefer the topmost intersecting section
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0) {
          const id = visible[0].target.id;
          if (id) setActive(id);
          return;
        }

        // Fallback: pick last section above the fold mid-line
        const y = window.scrollY + 120;
        let current = ids[0];
        for (const el of elements) {
          if (el.offsetTop <= y) current = el.id;
        }
        setActive(current);
      },
      {
        root: null,
        rootMargin: '-20% 0px -65% 0px',
        threshold: [0, 0.1, 0.25, 0.5, 1],
      }
    );

    for (const el of elements) observer.observe(el);

    // Initial + hash on load
    const hash = typeof window !== 'undefined' ? window.location.hash.slice(1) : '';
    if (hash && ids.includes(hash)) {
      setActive(hash);
    } else {
      const y = window.scrollY + 120;
      let current = ids[0];
      for (const el of elements) {
        if (el.offsetTop <= y) current = el.id;
      }
      setActive(current);
    }

    const onScroll = () => {
      if (clickingRef.current) return;
      const y = window.scrollY + 120;
      let current = ids[0];
      for (const el of elements) {
        if (el.offsetTop <= y) current = el.id;
      }
      // Near bottom: force last section
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48;
      if (nearBottom) current = ids[ids.length - 1];
      setActive(current);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, [sections, setActive]);

  // Keep active link visible inside sticky nav
  useEffect(() => {
    const link = linkRefs.current.get(activeId);
    const nav = navRef.current;
    if (!link || !nav) return;
    const linkTop = link.offsetTop;
    const linkBottom = linkTop + link.offsetHeight;
    const viewTop = nav.scrollTop;
    const viewBottom = viewTop + nav.clientHeight;
    if (linkTop < viewTop + 8) {
      nav.scrollTo({ top: Math.max(0, linkTop - 24), behavior: 'smooth' });
    } else if (linkBottom > viewBottom - 8) {
      nav.scrollTo({ top: linkBottom - nav.clientHeight + 24, behavior: 'smooth' });
    }
  }, [activeId]);

  function onNavClick(id: string) {
    clickingRef.current = true;
    setActive(id);
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    // Resume spy after smooth scroll settles
    clickTimerRef.current = setTimeout(() => {
      clickingRef.current = false;
    }, 700);
  }

  return (
    <aside className="hidden lg:block w-56 shrink-0">
      <nav
        ref={navRef}
        className="sticky top-24 text-sm space-y-0.5 max-h-[calc(100vh-8rem)] overflow-y-auto pr-2"
        aria-label="On this page"
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-3 px-3">
          Contents
        </p>
        {sections.map((s) => {
          const active = s.id === activeId;
          return (
            <a
              key={s.id}
              href={`#${s.id}`}
              ref={(el) => {
                if (el) linkRefs.current.set(s.id, el);
                else linkRefs.current.delete(s.id);
              }}
              onClick={() => onNavClick(s.id)}
              aria-current={active ? 'location' : undefined}
              className={[
                'group relative block py-1.5 px-3 text-[13px] transition-colors duration-150',
                active
                  ? 'text-slate-900 font-medium'
                  : 'text-slate-500 hover:text-slate-800',
              ].join(' ')}
            >
              {s.label}
              {/* minimalist underline */}
              <span
                aria-hidden
                className={[
                  'pointer-events-none absolute left-3 right-3 bottom-0.5 h-px origin-left bg-sky-600 transition-transform duration-200 ease-out',
                  active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-50 group-hover:bg-slate-300',
                ].join(' ')}
              />
            </a>
          );
        })}
      </nav>
    </aside>
  );
}
