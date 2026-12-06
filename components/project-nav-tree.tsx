'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { PROJECT_TABS, projectTabHref, projectTabLabels } from '@/lib/editor-v2/project-routes';
import {
  PROJECT_NAV_LIMIT,
  currentProjectRoute,
  nextNavIndex,
  visibleProjects,
  type NavProject,
} from '@/lib/editor-v2/project-nav';

const COPY = {
  nl: {
    filter: 'Filter projecten',
    all: (n: number) => `Alle projecten (${n})`,
    toggle: (name: string) => `Onderdelen van ${name}`,
    none: 'Geen projecten',
  },
  en: {
    filter: 'Filter projects',
    all: (n: number) => `All projects (${n})`,
    toggle: (name: string) => `Sections of ${name}`,
    none: 'No projects',
  },
};

/**
 * ED-24 (Editor v2): the projects under "Projects" in the app sidebar. Each
 * project expands into its section routes; the current project is expanded
 * and its current section marked. Disclosure buttons carry aria-expanded;
 * Up/Down/Home/End move focus, Right opens and Left closes a project.
 */
export function ProjectNavTree({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  const { t, i18n } = useTranslation('dashboard');
  const lng = i18n?.language;
  const nl = !!lng && lng.toLowerCase().startsWith('nl');
  const copy = nl ? COPY.nl : COPY.en;
  const labels = projectTabLabels(lng);
  const route = currentProjectRoute(pathname);
  const currentId = route?.projectId ?? null;

  const [projects, setProjects] = useState<NavProject[] | null>(null);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(currentId ? [currentId] : []),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const uid = useId();

  useEffect(() => {
    let alive = true;
    fetch('/api/projects')
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d: { projects?: NavProject[] }) => alive && setProjects(d.projects ?? []))
      .catch(() => alive && setProjects([]));
    return () => {
      alive = false;
    };
  }, []);

  // Navigating into another project expands it.
  useEffect(() => {
    if (currentId) setOpen((prev) => (prev.has(currentId) ? prev : new Set([...prev, currentId])));
  }, [currentId]);

  const { items, hidden } = useMemo(
    () => visibleProjects(projects ?? [], { filter, currentId }),
    [projects, filter, currentId],
  );

  const toggle = (id: string, next?: boolean) =>
    setOpen((prev) => {
      const s = new Set(prev);
      if (next ?? !s.has(id)) s.add(id);
      else s.delete(id);
      return s;
    });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (el.tagName === 'INPUT') return;
    const list = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-nav-item]') ?? [])];
    const i = list.indexOf(el);
    const pid = el.dataset.projectId;
    if (pid && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const isOpen = open.has(pid);
      if (e.key === 'ArrowRight' && !isOpen) toggle(pid, true);
      else if (e.key === 'ArrowLeft' && el.dataset.navItem === 'route') {
        rootRef.current
          ?.querySelector<HTMLElement>(`[data-nav-item="project"][data-project-id="${pid}"]`)
          ?.focus();
      } else if (e.key === 'ArrowLeft' && isOpen) toggle(pid, false);
      return;
    }
    const next = nextNavIndex(e.key, i, list.length);
    if (next === null || i < 0) return;
    e.preventDefault();
    list[next].focus();
  };

  if (projects === null) return null;
  const many = projects.length > PROJECT_NAV_LIMIT;
  return (
    <div ref={rootRef} onKeyDown={onKeyDown} data-testid="project-nav-tree" className="pl-3">
      {many && (
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('nav.filterProjects', { defaultValue: copy.filter })}
          aria-label={t('nav.filterProjects', { defaultValue: copy.filter })}
          data-testid="project-nav-filter"
          className="mb-1 mt-1 h-7 w-full rounded border border-slate-700 bg-slate-900 px-2 text-xs text-white placeholder:text-slate-500"
        />
      )}
      {items.length === 0 && <p className="px-2 py-1 text-xs text-slate-500">{copy.none}</p>}
      <ul className="space-y-0.5">
        {items.map((p) => {
          const isOpen = open.has(p.id);
          const isCurrent = p.id === currentId;
          const groupId = `${uid}-${p.id}`;
          return (
            <li key={p.id}>
              <div className="flex items-center">
                <button
                  type="button"
                  data-nav-item="project"
                  data-project-id={p.id}
                  aria-expanded={isOpen}
                  aria-controls={groupId}
                  aria-label={copy.toggle(p.name)}
                  onClick={() => toggle(p.id)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <ChevronRight
                    size={14}
                    className={`transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-90' : ''}`}
                  />
                </button>
                <Link
                  href={projectTabHref(p.id, 'translations')}
                  onClick={onNavigate}
                  data-nav-item="link"
                  className={`min-w-0 flex-1 truncate rounded px-1.5 py-1 text-xs ${
                    isCurrent ? 'font-semibold text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {p.name}
                </Link>
              </div>
              {isOpen && (
                <ul id={groupId} className="ml-6 space-y-0.5 border-l border-slate-700 pl-2">
                  {PROJECT_TABS.map((tab) => {
                    const active = isCurrent && route?.tab === tab;
                    return (
                      <li key={tab}>
                        <Link
                          href={projectTabHref(p.id, tab)}
                          onClick={onNavigate}
                          data-nav-item="route"
                          data-project-id={p.id}
                          aria-current={active ? 'page' : undefined}
                          data-testid={`nav-route-${p.id}-${tab}`}
                          className={`block truncate rounded px-1.5 py-0.5 text-xs ${
                            active
                              ? 'bg-lx-accent text-white'
                              : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          {t(`nav.projectTab.${tab}`, { defaultValue: labels[tab] })}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <Link
          href="/"
          onClick={onNavigate}
          data-nav-item="link"
          data-testid="project-nav-all"
          className="mt-1 block rounded px-1.5 py-1 text-xs text-sky-300 hover:text-white"
        >
          {copy.all(projects.length)}
        </Link>
      )}
    </div>
  );
}
