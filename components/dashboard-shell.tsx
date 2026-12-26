'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { docsSiteUrl } from '@/lib/docs-redirects';
import { isProjectsSection } from '@/lib/editor-v2/project-nav';
import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  readThemePreference,
  setThemePreference,
  type ThemePreference,
} from '@/lib/theme';
import {
  BookOpen,
  ClipboardList,
  ExternalLink,
  FolderKanban,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  Shield,
  Sun,
  User,
  X,
} from 'lucide-react';
import { AccentPicker } from '@/components/accent-picker';
import { CommandPalette } from '@/components/command-palette';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { NotificationBell } from '@/components/notification-bell';
import { OperationsCenter } from '@/components/operations-center';
import { useTranslation } from 'react-i18next';

export interface DashboardShellProject {
  id: string;
  name: string;
  orgSlug?: string;
}

const THEME_OPTIONS: { value: ThemePreference; icon: typeof Monitor }[] = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
];

function computeInitials(userName?: string, userEmail?: string, orgName?: string): string {
  const raw = (userName || userEmail || orgName || '').trim();
  if (!raw) return '?';
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  return raw.charAt(0).toUpperCase();
}

export function DashboardShell({
  children,
  orgName,
  orgSlug,
  userName,
  userEmail,
  projectId,
  projectName,
  pageTitle,
  isPlatformAdmin = false,
  projectContextSlot = null,
  commandPaletteSlot = null,
  readinessBadgeSlot = null,
  appVersion,
  projects: initialProjects,
}: {
  children: React.ReactNode;
  orgName: string;
  orgSlug?: string;
  userName?: string;
  userEmail?: string;
  projectId?: string;
  projectName?: string;
  pageTitle?: string;
  isPlatformAdmin?: boolean;
  projectContextSlot?: React.ReactNode;
  commandPaletteSlot?: React.ReactNode;
  readinessBadgeSlot?: React.ReactNode;
  appVersion?: string;
  projects?: DashboardShellProject[];
}) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const buildVersion = appVersion ?? process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev';
  const { t } = useTranslation('auth');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerQuery, setDrawerQuery] = useState('');
  const [projects, setProjects] = useState<DashboardShellProject[]>(initialProjects ?? []);
  const [projectsLoaded, setProjectsLoaded] = useState(Boolean(initialProjects));
  const [loadedOrgSlug, setLoadedOrgSlug] = useState(orgSlug);

  const [profileOpen, setProfileOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [signingOut, setSigningOut] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const drawerSearchRef = useRef<HTMLInputElement>(null);

  const effectiveOrgSlug = orgSlug || loadedOrgSlug || '';

  // Sync theme preference with localStorage and /profile page
  useEffect(() => {
    setTheme(readThemePreference());
    const sync = () => setTheme(readThemePreference());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) sync();
    };
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Close drawer and profile menu on navigation
  useEffect(() => {
    setDrawerOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  // Body scroll lock while drawer is open
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  // Escape closes drawer and/or profile dropdown
  useEffect(() => {
    if (!drawerOpen && !profileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (drawerOpen) setDrawerOpen(false);
        if (profileOpen) setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, profileOpen]);

  // Close profile menu on outside click
  useEffect(() => {
    if (!profileOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [profileOpen]);

  // Fetch projects when drawer opens
  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects');
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        orgSlug?: string;
        projects?: { id: string; name: string; orgSlug?: string }[];
      } | null;
      if (!data || !Array.isArray(data.projects)) return;
      const slug = typeof data.orgSlug === 'string' ? data.orgSlug : orgSlug;
      if (slug) setLoadedOrgSlug(slug);
      setProjects(
        data.projects
          .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
          .map((p) => ({
            id: p.id,
            name: p.name,
            orgSlug: typeof p.orgSlug === 'string' ? p.orgSlug : slug,
          })),
      );
      setProjectsLoaded(true);
    } catch {
      setProjectsLoaded(true);
    }
  }, [orgSlug]);

  useEffect(() => {
    if (!drawerOpen) return;
    setDrawerQuery('');
    void fetchProjects();
  }, [drawerOpen, fetchProjects]);

  const filteredProjects = useMemo(() => {
    const q = drawerQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => {
      const slug = p.orgSlug || effectiveOrgSlug;
      const combined = slug ? `${slug}/${p.name}` : p.name;
      return combined.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
    });
  }, [projects, drawerQuery, effectiveOrgSlug]);

  function handleThemeChange(next: ThemePreference) {
    setTheme(next);
    setThemePreference(next);
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      setProfileOpen(false);
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const projectsActive = isProjectsSection(pathname);
  const tasksActive = pathname === '/tasks' || pathname.startsWith('/tasks/');
  const dashboardActive = pathname === '/' || pathname === '/dashboard';

  const resolvedPageTitle = useMemo(() => {
    if (pageTitle) return pageTitle;
    if (pathname === '/' || pathname === '/dashboard') {
      return t('appShell.contextDashboard', { defaultValue: 'Dashboard' });
    }
    if (pathname === '/projects/new') {
      return t('appShell.contextNewProject', { defaultValue: 'New project' });
    }
    if (pathname === '/tasks' || pathname.startsWith('/tasks/')) {
      return t('appShell.contextTasks', { defaultValue: 'My tasks' });
    }
    if (pathname === '/settings/api-keys') {
      return t('appShell.contextApiKeys', { defaultValue: 'API keys' });
    }
    if (pathname === '/settings' || pathname.startsWith('/settings/')) {
      return t('appShell.contextSettings', { defaultValue: 'Settings' });
    }
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      return t('appShell.contextAdmin', { defaultValue: 'Admin' });
    }
    if (pathname === '/profile' || pathname.startsWith('/profile/')) {
      return t('appShell.contextProfile', { defaultValue: 'Profile' });
    }
    if (pathname.startsWith('/projects/')) {
      return t('appShell.contextProjects', { defaultValue: 'Projects' });
    }
    return t('appShell.contextDashboard', { defaultValue: 'Dashboard' });
  }, [pageTitle, pathname, t]);

  const initials = computeInitials(userName, userEmail, orgName);
  const displayName =
    userName || userEmail || t('appShell.profileLink', { defaultValue: 'Profile' });
  const displaySubtext =
    userEmail && userEmail !== displayName ? userEmail : orgName || effectiveOrgSlug;

  const drawerContent =
    drawerOpen && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed inset-0 z-50" data-testid="nav-drawer-overlay">
            <button
              type="button"
              data-testid="nav-drawer-backdrop"
              className="fixed inset-0 bg-slate-950/60"
              aria-label={t('appShell.closeMenu', { defaultValue: 'Close navigation menu' })}
              onClick={() => setDrawerOpen(false)}
            />
            <aside
              id="app-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={t('appShell.navigationMenu', { defaultValue: 'Navigation' })}
              data-testid="nav-drawer"
              className="fixed inset-y-0 left-0 z-10 flex w-[min(20rem,88vw)] flex-col border-r border-lx-line bg-white text-lx-ink shadow-2xl dark:bg-lx-surface"
            >
              {/* Drawer header */}
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-lx-line px-4">
                <Link
                  href="/"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lx-accent text-xs font-bold tracking-tight text-lx-accent-ink">
                    LX
                  </span>
                  <span className="truncate text-sm font-semibold text-lx-ink">LexiSync</span>
                </Link>
                <button
                  type="button"
                  data-testid="nav-drawer-close"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t('appShell.closeMenu', { defaultValue: 'Close navigation menu' })}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-lx-ink-muted transition-colors hover:bg-slate-100 hover:text-lx-ink dark:hover:bg-lx-surface-hover"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Primary navigation */}
              <nav className="shrink-0 space-y-1 px-3 py-3" aria-label="Primary">
                <Link
                  href="/"
                  onClick={() => setDrawerOpen(false)}
                  aria-current={dashboardActive ? 'page' : undefined}
                  data-testid="drawer-nav-dashboard"
                  className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                    dashboardActive
                      ? 'bg-lx-accent-soft text-lx-accent-text'
                      : 'text-lx-ink hover:bg-slate-100 dark:hover:bg-lx-surface-hover'
                  }`}
                >
                  <LayoutGrid size={17} className="shrink-0" />
                  <span className="truncate">
                    {t('appShell.navDashboard', { defaultValue: 'Dashboard' })}
                  </span>
                </Link>

                <Link
                  href="/tasks"
                  onClick={() => setDrawerOpen(false)}
                  aria-current={tasksActive ? 'page' : undefined}
                  data-testid="drawer-nav-tasks"
                  className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                    tasksActive
                      ? 'bg-lx-accent-soft text-lx-accent-text'
                      : 'text-lx-ink hover:bg-slate-100 dark:hover:bg-lx-surface-hover'
                  }`}
                >
                  <ClipboardList size={17} className="shrink-0" />
                  <span className="truncate">
                    {t('appShell.navTasks', { defaultValue: 'My tasks' })}
                  </span>
                </Link>

                <a
                  href={docsSiteUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDrawerOpen(false)}
                  data-testid="drawer-nav-docs"
                  className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium text-lx-ink transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
                >
                  <BookOpen size={17} className="shrink-0" />
                  <span className="truncate">
                    {t('appShell.navDocs', { defaultValue: 'Docs' })}
                  </span>
                  <ExternalLink size={13} className="ml-auto shrink-0 text-lx-ink-muted" />
                </a>
              </nav>

              {/* Searchable Projects list (GitHub "Top repositories" style) */}
              <div className="flex min-h-0 flex-1 flex-col border-t border-lx-line px-3 py-3">
                <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-lx-ink-muted">
                  {t('appShell.drawerProjectsHeading', { defaultValue: 'Projects' })}
                </p>
                <div className="relative mb-2">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-lx-ink-muted"
                  />
                  <input
                    ref={drawerSearchRef}
                    type="search"
                    value={drawerQuery}
                    onChange={(e) => setDrawerQuery(e.target.value)}
                    placeholder={t('appShell.drawerSearchPlaceholder', {
                      defaultValue: 'Search projects…',
                    })}
                    aria-label={t('appShell.drawerSearchLabel', {
                      defaultValue: 'Filter projects',
                    })}
                    data-testid="drawer-project-search"
                    className="w-full rounded-lg border border-lx-line bg-slate-50 py-1.5 pl-8 pr-2.5 text-sm text-lx-ink placeholder:text-lx-ink-muted focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent dark:bg-lx-surface-subtle"
                  />
                </div>
                <ul
                  data-testid="drawer-projects-list"
                  className="min-h-0 flex-1 space-y-0.5 overflow-y-auto"
                >
                  {!projectsLoaded && projects.length === 0 ? (
                    <li className="px-2 py-2 text-xs text-lx-ink-muted">
                      {t('appShell.drawerLoading', { defaultValue: 'Loading projects…' })}
                    </li>
                  ) : filteredProjects.length === 0 ? (
                    <li className="px-2 py-2 text-xs text-lx-ink-muted">
                      {drawerQuery.trim()
                        ? t('appShell.drawerNoMatches', { defaultValue: 'No matching projects' })
                        : t('appShell.drawerNoProjects', { defaultValue: 'No projects yet' })}
                    </li>
                  ) : (
                    filteredProjects.map((project) => {
                      const slug = project.orgSlug || effectiveOrgSlug;
                      const active =
                        pathname === `/projects/${project.id}` ||
                        pathname.startsWith(`/projects/${project.id}/`);
                      return (
                        <li key={project.id}>
                          <Link
                            href={`/projects/${project.id}`}
                            onClick={() => setDrawerOpen(false)}
                            aria-current={active ? 'page' : undefined}
                            data-testid={`drawer-project-${project.id}`}
                            className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
                              active
                                ? 'bg-lx-accent-soft font-medium text-lx-accent-text'
                                : 'text-lx-ink hover:bg-slate-100 dark:hover:bg-lx-surface-hover'
                            }`}
                          >
                            <FolderKanban size={15} className="shrink-0 text-lx-ink-muted" />
                            <span className="truncate">
                              {slug ? (
                                <>
                                  <span className="text-lx-ink-muted">{slug}/</span>
                                  <span className="font-medium">{project.name}</span>
                                </>
                              ) : (
                                <span className="font-medium">{project.name}</span>
                              )}
                            </span>
                          </Link>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>

              {/* Drawer footer: build version */}
              <div className="shrink-0 border-t border-lx-line px-4 py-2.5">
                <p
                  data-testid="app-build-version"
                  title={buildVersion}
                  className="truncate font-mono text-[11px] text-lx-ink-muted"
                >
                  {buildVersion}
                </p>
              </div>
            </aside>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="flex min-h-svh flex-col bg-[var(--lx-canvas)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:text-lx-ink focus:shadow dark:focus:bg-lx-surface"
      >
        {t('appShell.skipToContent', { defaultValue: 'Skip to content' })}
      </a>

      {/* Full-width top navbar */}
      <header
        className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-lx-line bg-white px-3 dark:bg-lx-surface sm:gap-3 sm:px-4"
        data-testid="top-bar"
      >
        {/* Left: Hamburger + LX logo + context */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            data-testid="nav-drawer-trigger"
            onClick={() => setDrawerOpen(true)}
            aria-label={t('appShell.openMenu', { defaultValue: 'Open navigation menu' })}
            aria-expanded={drawerOpen}
            aria-controls={drawerOpen ? 'app-nav-drawer' : undefined}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-lx-line text-lx-ink transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
          >
            <Menu size={18} />
          </button>

          <Link
            href="/"
            data-testid="top-bar-logo"
            title="LexiSync"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lx-accent text-xs font-bold tracking-tight text-lx-accent-ink transition-colors hover:bg-lx-accent-hover"
          >
            LX
          </Link>

          <div data-testid="top-bar-context" className="flex min-w-0 items-center gap-1.5 text-sm">
            {projectName ? (
              <>
                {(effectiveOrgSlug || orgName) && (
                  <>
                    <Link
                      href="/"
                      className="hidden max-w-[10rem] truncate text-lx-ink-muted transition-colors hover:text-lx-ink sm:inline"
                    >
                      {effectiveOrgSlug || orgName}
                    </Link>
                    <span aria-hidden="true" className="hidden text-lx-ink-muted sm:inline">
                      /
                    </span>
                  </>
                )}
                {projectId ? (
                  <Link
                    href={`/projects/${projectId}`}
                    className="truncate font-semibold text-lx-ink hover:underline"
                  >
                    {projectName}
                  </Link>
                ) : (
                  <span className="truncate font-semibold text-lx-ink">{projectName}</span>
                )}
                {projectContextSlot}
              </>
            ) : (
              <span className="truncate font-semibold text-lx-ink">{resolvedPageTitle}</span>
            )}
          </div>
        </div>

        {/* Right: Search trigger, quick nav icons, notifications, operations, profile dropdown */}
        <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="flex min-w-0 items-center justify-end" data-testid="command-palette-slot">
            {commandPaletteSlot ?? (
              <CommandPalette
                orgSlug={effectiveOrgSlug || undefined}
                isPlatformAdmin={isPlatformAdmin}
              />
            )}
          </div>

          <div className="shrink-0" data-testid="readiness-badge-slot">
            {readinessBadgeSlot}
          </div>

          <Link
            href="/"
            data-testid="topbar-projects-link"
            aria-label={t('appShell.navProjects', { defaultValue: 'Projects' })}
            title={t('appShell.navProjects', { defaultValue: 'Projects' })}
            aria-current={projectsActive ? 'page' : undefined}
            className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors sm:inline-flex ${
              projectsActive
                ? 'border-lx-line-strong bg-lx-accent-soft text-lx-accent-text'
                : 'border-transparent text-lx-ink-muted hover:bg-slate-100 hover:text-lx-ink dark:hover:bg-lx-surface-hover'
            }`}
          >
            <FolderKanban size={18} />
          </Link>

          <Link
            href="/tasks"
            data-testid="topbar-tasks-link"
            aria-label={t('appShell.navTasks', { defaultValue: 'My tasks' })}
            title={t('appShell.navTasks', { defaultValue: 'My tasks' })}
            aria-current={tasksActive ? 'page' : undefined}
            className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors sm:inline-flex ${
              tasksActive
                ? 'border-lx-line-strong bg-lx-accent-soft text-lx-accent-text'
                : 'border-transparent text-lx-ink-muted hover:bg-slate-100 hover:text-lx-ink dark:hover:bg-lx-surface-hover'
            }`}
          >
            <ClipboardList size={18} />
          </Link>

          <div className="shrink-0">
            <NotificationBell />
          </div>

          <div className="shrink-0">
            <OperationsCenter mode="bell" />
          </div>

          {/* Profile dropdown */}
          <div ref={profileMenuRef} className="relative shrink-0">
            <button
              type="button"
              data-testid="profile-menu-trigger"
              onClick={() => setProfileOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              title={displayName}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-lx-line-strong bg-slate-100 text-xs font-semibold text-lx-ink transition-colors hover:bg-slate-200 dark:bg-lx-surface-subtle dark:hover:bg-lx-surface-hover"
            >
              <span>{initials}</span>
              <span className="sr-only">
                {' '}
                {t('appShell.profileMenu', { defaultValue: 'Account menu' })}
              </span>
            </button>

            {profileOpen && (
              <div
                role="menu"
                data-testid="profile-menu"
                aria-label={t('appShell.profileMenu', { defaultValue: 'Account menu' })}
                className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-lx-line bg-white shadow-xl dark:bg-lx-surface"
              >
                {/* User info */}
                <div className="border-b border-lx-line px-4 py-3">
                  <p
                    className="truncate text-sm font-semibold text-lx-ink"
                    data-testid="profile-menu-name"
                  >
                    {displayName}
                  </p>
                  {displaySubtext && (
                    <p
                      className="mt-0.5 truncate text-xs text-lx-ink-muted"
                      data-testid="profile-menu-email"
                    >
                      {displaySubtext}
                    </p>
                  )}
                </div>

                {/* Profile link */}
                <div className="border-b border-lx-line p-1.5">
                  <Link
                    href="/profile"
                    role="menuitem"
                    data-testid="profile-menu-profile"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-lx-ink transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
                  >
                    <User size={16} className="shrink-0 text-lx-ink-muted" />
                    <span>{t('appShell.profileLink', { defaultValue: 'Profile' })}</span>
                  </Link>
                </div>

                {/* Theme & Language */}
                <div className="space-y-3 border-b border-lx-line px-4 py-3">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-lx-ink-muted">
                      {t('appShell.themeHeading', { defaultValue: 'Theme' })}
                    </p>
                    <div
                      data-testid="profile-menu-theme"
                      className="grid grid-cols-3 gap-1 rounded-lg border border-lx-line bg-slate-50 p-1 dark:bg-lx-surface-subtle"
                    >
                      {THEME_OPTIONS.map(({ value, icon: Icon }) => {
                        const active = theme === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            data-testid={`profile-theme-${value}`}
                            aria-pressed={active}
                            onClick={() => handleThemeChange(value)}
                            className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                              active
                                ? 'bg-white text-lx-ink shadow-sm dark:bg-lx-surface'
                                : 'text-lx-ink-muted hover:text-lx-ink'
                            }`}
                          >
                            <Icon size={13} />
                            <span>
                              {t(`profile.theme.${value}`, {
                                defaultValue: value.charAt(0).toUpperCase() + value.slice(1),
                              })}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <AccentPicker testIdPrefix="profile-menu-accent" />

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-lx-ink-muted">
                      {t('appShell.languageHeading', { defaultValue: 'Language' })}
                    </span>
                    <div data-testid="profile-menu-language">
                      <LanguageSwitcher variant="light" />
                    </div>
                  </div>
                </div>

                {/* Org Settings & Admin */}
                <div className="border-b border-lx-line p-1.5">
                  <Link
                    href="/settings"
                    role="menuitem"
                    data-testid="profile-menu-settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-lx-ink transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
                  >
                    <KeyRound size={16} className="shrink-0 text-lx-ink-muted" />
                    <span>{t('appShell.orgSettings', { defaultValue: 'Org settings' })}</span>
                  </Link>
                  {isPlatformAdmin && (
                    <Link
                      href="/admin"
                      role="menuitem"
                      data-testid="profile-menu-admin"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-lx-ink transition-colors hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
                    >
                      <Shield size={16} className="shrink-0 text-lx-ink-muted" />
                      <span>{t('appShell.adminLink', { defaultValue: 'Admin' })}</span>
                    </Link>
                  )}
                </div>

                {/* Sign out */}
                <div className="border-b border-lx-line p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="profile-menu-signout"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-lx-ink transition-colors hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-lx-surface-hover"
                  >
                    <LogOut size={16} className="shrink-0 text-lx-ink-muted" />
                    <span>
                      {signingOut
                        ? t('appShell.signingOut', { defaultValue: 'Signing out…' })
                        : t('appShell.signOut', { defaultValue: 'Sign out' })}
                    </span>
                  </button>
                </div>

                {/* Build version footer */}
                <div className="px-4 py-2">
                  <p
                    data-testid="profile-build-version"
                    title={buildVersion}
                    className="truncate font-mono text-[11px] text-lx-ink-muted"
                  >
                    {buildVersion}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="main" aria-label="Main content" className="min-h-0 min-w-0 flex-1">
        {children}
      </main>

      {drawerContent}
    </div>
  );
}
