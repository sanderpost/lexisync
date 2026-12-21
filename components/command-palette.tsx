'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen,
  ClipboardList,
  Clock,
  Command,
  FolderGit2,
  LayoutGrid,
  Search,
  Settings,
  Shield,
  Terminal,
  User,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePaletteActions } from '@/components/palette-registry';
import { docsSiteUrl } from '@/lib/docs-redirects';
import {
  readRecentProjects,
  recordRecentProject,
  syncRecentProjects,
  type RecentProject,
} from '@/lib/recent-projects';

type ProjectItem = {
  id: string;
  name: string;
  orgSlug: string;
};

type PaletteItem = {
  id: string;
  section: 'recent' | 'projects' | 'editor' | 'navigation';
  label: string;
  orgSlug?: string;
  hint?: string;
  kind: 'recent' | 'project' | 'editor' | 'nav';
  navIcon?: 'dashboard' | 'tasks' | 'settings' | 'admin' | 'profile' | 'docs';
  run: () => void;
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"], .cm-editor, .cm-content')) return true;
  return false;
}

function projectDisplayName(orgSlug: string, name: string): string {
  return orgSlug ? orgSlug + '/' + name : name;
}

export function CommandPalette({
  orgSlug: initialOrgSlug = '',
  isPlatformAdmin = false,
}: {
  orgSlug?: string;
  isPlatformAdmin?: boolean;
} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation('auth');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loadedOrgSlug, setLoadedOrgSlug] = useState(initialOrgSlug);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => readRecentProjects());
  const inputRef = useRef<HTMLInputElement>(null);
  const fetchedRef = useRef(false);
  // Commands registered by the current page (e.g. Editor v2, ED-3).
  const extra = usePaletteActions();
  const effectiveOrgSlug = initialOrgSlug || loadedOrgSlug;

  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects');
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        orgSlug?: string;
        projects?: { id: string; name: string; orgSlug?: string }[];
      } | null;
      if (!data || !Array.isArray(data.projects)) return;
      const slug = typeof data.orgSlug === 'string' ? data.orgSlug : initialOrgSlug;
      if (slug) setLoadedOrgSlug(slug);
      const list: ProjectItem[] = data.projects
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
        .map((p) => ({
          id: p.id,
          name: p.name,
          orgSlug: typeof p.orgSlug === 'string' ? p.orgSlug : slug,
        }));
      setProjects(list);
      fetchedRef.current = true;
      setRecentProjects(syncRecentProjects(list, slug));
    } catch {
      /* ignore network errors in offline/test environments */
    }
  }, [initialOrgSlug]);

  // Refresh project list when modal opens.
  useEffect(() => {
    if (!open) return;
    setRecentProjects(readRecentProjects());
    void fetchProjects();
  }, [open, fetchProjects]);

  // Record currently visited project in localStorage recent projects.
  useEffect(() => {
    const match = pathname?.match(/^\/projects\/([^/]+)/);
    const currentId = match?.[1];
    if (!currentId || currentId === 'new') return;
    const found = projects.find((p) => p.id === currentId);
    if (found) {
      setRecentProjects(
        recordRecentProject({
          id: found.id,
          name: found.name,
          orgSlug: found.orgSlug || effectiveOrgSlug,
        }),
      );
      return;
    }
    if (!fetchedRef.current) {
      void fetchProjects();
    }
  }, [pathname, projects, effectiveOrgSlug, fetchProjects]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
  }, []);

  const jumpToProject = useCallback(
    (p: { id: string; name: string; orgSlug: string }) => {
      setRecentProjects(
        recordRecentProject({
          id: p.id,
          name: p.name,
          orgSlug: p.orgSlug || effectiveOrgSlug,
        }),
      );
      close();
      router.push('/projects/' + p.id);
    },
    [close, effectiveOrgSlug, router],
  );

  const editorOwnsSlash = useMemo(() => extra.some((a) => a.hint === '/'), [extra]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        close();
        return;
      }
      if (
        e.key === '/' &&
        !open &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.defaultPrevented &&
        !editorOwnsSlash &&
        !isEditableTarget(e.target)
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close, editorOwnsSlash]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  const jumpToHint = t('commandPalette.jumpTo', { defaultValue: 'Jump to' });

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];
    const recentIds = new Set<string>();

    // 1. Recent projects
    for (const p of recentProjects) {
      const slug = p.orgSlug || effectiveOrgSlug;
      const full = projectDisplayName(slug, p.name);
      if (!q || full.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) {
        recentIds.add(p.id);
        list.push({
          id: 'recent:' + p.id,
          section: 'recent',
          label: p.name,
          orgSlug: slug,
          hint: jumpToHint,
          kind: 'recent',
          run: () => jumpToProject({ id: p.id, name: p.name, orgSlug: slug }),
        });
      }
    }

    // 2. Searchable Projects list ({org-slug}/{project-name})
    for (const p of projects) {
      if (!q && recentIds.has(p.id)) continue;
      const slug = p.orgSlug || effectiveOrgSlug;
      const full = projectDisplayName(slug, p.name);
      if (
        !q ||
        full.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        slug.toLowerCase().includes(q)
      ) {
        list.push({
          id: 'project:' + p.id,
          section: 'projects',
          label: p.name,
          orgSlug: slug,
          hint: jumpToHint,
          kind: 'project',
          run: () => jumpToProject({ id: p.id, name: p.name, orgSlug: slug }),
        });
      }
    }

    // 3. Editor commands (when inside editor)
    for (const a of extra) {
      if (!q || a.label.toLowerCase().includes(q)) {
        list.push({
          id: 'editor:' + a.id,
          section: 'editor',
          label: a.label,
          hint: a.hint,
          kind: 'editor',
          run: () => {
            close();
            a.run();
          },
        });
      }
    }

    // 4. Quick navigation
    const navItems: {
      id: string;
      label: string;
      icon: PaletteItem['navIcon'];
      run: () => void;
    }[] = [
      {
        id: 'nav:dashboard',
        label: t('commandPalette.navDashboard', { defaultValue: 'Dashboard' }),
        icon: 'dashboard',
        run: () => {
          close();
          router.push('/');
        },
      },
      {
        id: 'nav:tasks',
        label: t('commandPalette.navTasks', { defaultValue: 'My tasks' }),
        icon: 'tasks',
        run: () => {
          close();
          router.push('/tasks');
        },
      },
      {
        id: 'nav:settings',
        label: t('commandPalette.navSettings', { defaultValue: 'Settings' }),
        icon: 'settings',
        run: () => {
          close();
          router.push('/settings');
        },
      },
      ...(isPlatformAdmin
        ? [
            {
              id: 'nav:admin',
              label: t('commandPalette.navAdmin', { defaultValue: 'Admin' }),
              icon: 'admin' as const,
              run: () => {
                close();
                router.push('/admin');
              },
            },
          ]
        : []),
      {
        id: 'nav:profile',
        label: t('commandPalette.navProfile', { defaultValue: 'Profile' }),
        icon: 'profile',
        run: () => {
          close();
          router.push('/profile');
        },
      },
      {
        id: 'nav:docs',
        label: t('commandPalette.navDocs', { defaultValue: 'Docs' }),
        icon: 'docs',
        run: () => {
          close();
          window.open(docsSiteUrl(), '_blank', 'noopener,noreferrer');
        },
      },
    ];

    for (const n of navItems) {
      if (!q || n.label.toLowerCase().includes(q)) {
        list.push({
          id: n.id,
          section: 'navigation',
          label: n.label,
          kind: 'nav',
          navIcon: n.icon,
          run: n.run,
        });
      }
    }

    return list;
  }, [
    query,
    recentProjects,
    projects,
    extra,
    effectiveOrgSlug,
    jumpToHint,
    jumpToProject,
    close,
    router,
    t,
    isPlatformAdmin,
  ]);

  // Reset active index when query or list shrinks.
  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[activeIndex] ?? items[0];
      item?.run();
    }
  };

  const sections = useMemo(() => {
    const order: PaletteItem['section'][] = ['recent', 'projects', 'editor', 'navigation'];
    const headings: Record<PaletteItem['section'], string> = {
      recent: t('commandPalette.recentHeading', { defaultValue: 'Recent' }),
      projects: t('commandPalette.projectsHeading', { defaultValue: 'Projects' }),
      editor: t('commandPalette.editorHeading', { defaultValue: 'Editor commands' }),
      navigation: t('commandPalette.navigationHeading', { defaultValue: 'Navigation' }),
    };
    const out: {
      key: PaletteItem['section'];
      heading: string;
      entries: { item: PaletteItem; index: number }[];
    }[] = [];
    for (const sec of order) {
      const entries: { item: PaletteItem; index: number }[] = [];
      items.forEach((item, index) => {
        if (item.section === sec) entries.push({ item, index });
      });
      if (entries.length > 0) {
        out.push({ key: sec, heading: headings[sec], entries });
      }
    }
    return out;
  }, [items, t]);

  function renderItemIcon(item: PaletteItem) {
    if (item.kind === 'recent') {
      return <Clock size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
    }
    if (item.kind === 'project') {
      return <FolderGit2 size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
    }
    if (item.kind === 'editor') {
      return <Terminal size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
    }
    switch (item.navIcon) {
      case 'dashboard':
        return <LayoutGrid size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      case 'tasks':
        return <ClipboardList size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      case 'settings':
        return <Settings size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      case 'admin':
        return <Shield size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      case 'profile':
        return <User size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      case 'docs':
        return <BookOpen size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />;
      default:
        return null;
    }
  }

  const modal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-[12vh]"
            data-testid="command-palette-overlay"
            onClick={close}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('commandPalette.dialogLabel', { defaultValue: 'Search or jump to' })}
              data-testid="command-palette-dialog"
              className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-lx-line dark:bg-lx-surface"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-lx-line">
                <Search size={16} className="shrink-0 text-slate-500 dark:text-slate-400" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onInputKeyDown}
                  placeholder={t('commandPalette.placeholder', {
                    defaultValue: 'Search projects, pages, or commands…',
                  })}
                  className="min-w-0 flex-1 bg-transparent text-sm text-lx-ink placeholder:text-slate-400 outline-none dark:placeholder:text-slate-500"
                  data-testid="command-palette-input"
                />
                <button
                  type="button"
                  onClick={close}
                  aria-label={t('commandPalette.footerClose', { defaultValue: 'Close' })}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:text-slate-400 dark:hover:bg-lx-surface-hover dark:hover:text-slate-200"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto py-2">
                {sections.length === 0 ? (
                  <p
                    data-testid="command-palette-empty"
                    className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    {t('commandPalette.empty', {
                      defaultValue: 'No matching projects or commands',
                    })}
                  </p>
                ) : (
                  sections.map((sec) => (
                    <div key={sec.key} className="mb-2 last:mb-0">
                      <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {sec.heading}
                      </div>
                      <ul>
                        {sec.entries.map(({ item, index }) => {
                          const active = index === activeIndex;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                data-testid={'palette-item-' + item.id}
                                data-active={active ? 'true' : 'false'}
                                onMouseEnter={() => setActiveIndex(index)}
                                onClick={() => item.run()}
                                className={
                                  'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors ' +
                                  (active
                                    ? 'bg-slate-100 text-lx-ink dark:bg-lx-surface-hover'
                                    : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover')
                                }
                              >
                                {renderItemIcon(item)}
                                {item.kind === 'project' || item.kind === 'recent' ? (
                                  <span className="min-w-0 flex-1 truncate">
                                    {item.orgSlug ? (
                                      <>
                                        <span className="text-slate-500 dark:text-slate-400">
                                          {item.orgSlug}/
                                        </span>
                                        <span className="font-medium text-lx-ink">
                                          {item.label}
                                        </span>
                                      </>
                                    ) : (
                                      <span className="font-medium text-lx-ink">{item.label}</span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                )}
                                {item.hint ? (
                                  <span className="ml-auto shrink-0 text-xs text-slate-500 dark:text-slate-400">
                                    {item.hint}
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))
                )}
              </div>
              <div className="flex items-center gap-4 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:border-lx-line dark:bg-lx-surface-subtle dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-lx-line-strong dark:bg-lx-surface">
                    ↑↓
                  </kbd>
                  {t('commandPalette.footerNavigate', { defaultValue: 'to navigate' })}
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-lx-line-strong dark:bg-lx-surface">
                    ↵
                  </kbd>
                  {t('commandPalette.footerSelect', { defaultValue: 'to select' })}
                </span>
                <span className="ml-auto inline-flex items-center gap-1">
                  <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-lx-line-strong dark:bg-lx-surface">
                    Esc
                  </kbd>
                  {t('commandPalette.footerClose', { defaultValue: 'to close' })}
                </span>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        data-testid="command-palette-trigger"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex w-full max-w-[14rem] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-500 transition-colors hover:bg-slate-100 dark:border-lx-line dark:bg-lx-surface-subtle dark:text-slate-400 dark:hover:bg-lx-surface-hover sm:w-56"
      >
        <Search size={14} className="shrink-0" />
        <span className="truncate">{t('commandPalette.trigger', { defaultValue: 'Search…' })}</span>
        <span className="ml-auto hidden items-center gap-1 sm:inline-flex">
          <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:border-lx-line-strong dark:bg-lx-surface dark:text-slate-300">
            /
          </kbd>
          <kbd className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-lx-line-strong dark:bg-lx-surface dark:text-slate-300">
            <Command size={10} />K
          </kbd>
        </span>
      </button>
      {modal}
    </>
  );
}
