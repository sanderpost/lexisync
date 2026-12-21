'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { docsSiteUrl } from '@/lib/docs-redirects';
import { isProjectsSection } from '@/lib/editor-v2/project-nav';
import { ProjectNavTree } from '@/components/project-nav-tree';
import {
  BookOpen,
  ChevronDown,
  ClipboardList,
  CreditCard,
  KeyRound,
  LayoutGrid,
  Menu,
  MoreHorizontal,
  Pin,
  PinOff,
  Shield,
  User,
  X,
} from 'lucide-react';
import { CommandPalette } from '@/components/command-palette';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { NotificationBell } from '@/components/notification-bell';
import { OperationsCenter } from '@/components/operations-center';
import { useTranslation } from 'react-i18next';
import { useEditorT } from '@/components/editor/use-editor-t';

export function DashboardShell({
  children,
  orgName,
  orgSlug,
  userName,
  isPlatformAdmin = false,
  commandPaletteSlot = null,
  readinessBadgeSlot = null,
  appVersion,
}: {
  children: React.ReactNode;
  orgName: string;
  orgSlug?: string;
  userName?: string;
  isPlatformAdmin?: boolean;
  commandPaletteSlot?: React.ReactNode;
  readinessBadgeSlot?: React.ReactNode;
  appVersion?: string;
}) {
  const pathname = usePathname();
  const buildVersion = appVersion ?? process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev';
  const { t } = useTranslation('dashboard');
  const et = useEditorT();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pinned, setPinned] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('lx-rail-pinned') === '1';
    } catch {
      return false;
    }
  });
  const [hovered, setHovered] = useState(false);

  // Close drawers on navigation
  useEffect(() => {
    setMobileOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onResize = () => {
      if (window.matchMedia('(min-width: 768px)').matches) {
        setMobileOpen(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mobileOpen && !moreOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen, moreOpen]);

  // Persist rail pinned state (write only)
  useEffect(() => {
    try {
      window.localStorage.setItem('lx-rail-pinned', pinned ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [pinned]);

  const expanded = pinned || hovered;
  // ED-24: Projects is active on every project page; its projects and their
  // section routes are listed below it.
  const isActive = (href: string) =>
    href === '/'
      ? isProjectsSection(pathname)
      : pathname === href || pathname.startsWith(href + '/');
  const [projectsOpen, setProjectsOpen] = useState(true);

  const nav = [
    {
      href: '/',
      label: t('nav.projects', { defaultValue: 'Projects' }),
      icon: LayoutGrid,
    },
    {
      href: '/tasks',
      label: et('tasks.title'),
      icon: ClipboardList,
    },
    {
      href: '/settings',
      label: t('nav.settings', { defaultValue: 'Settings' }),
      icon: KeyRound,
    },
    ...(isPlatformAdmin
      ? [
          {
            href: '/admin',
            label: t('nav.admin', { defaultValue: 'Admin' }),
            icon: Shield,
          },
        ]
      : []),
    {
      href: docsSiteUrl(),
      label: t('nav.docs', { defaultValue: 'Docs' }),
      icon: BookOpen,
      external: true,
    },
  ];

  // Mobile bottom nav: first 4 + "more"
  const bottomItems = nav.slice(0, 4);

  // Rendered for the desktop rail and the mobile drawer (ids stay unique).
  const renderRail = (variant: 'desktop' | 'mobile') => (
    <div className="flex h-full max-h-svh flex-col overflow-hidden bg-lx-sidebar text-white">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <Link
          href="/"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lx-accent text-xs font-bold tracking-tight text-white"
          onClick={() => setMobileOpen(false)}
        >
          LX
        </Link>
        {expanded && (
          <span className="truncate text-sm font-semibold">
            {t('brand', { defaultValue: 'LexiSync' })}
          </span>
        )}
        <button
          type="button"
          onClick={() => setPinned((p) => !p)}
          className="ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
          aria-label={
            pinned
              ? t('nav.unpin', { defaultValue: 'Unpin sidebar' })
              : t('nav.pin', { defaultValue: 'Pin sidebar' })
          }
          aria-pressed={pinned}
        >
          {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2" aria-label="Primary">
        {nav.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <div key={item.href}>
              <div className="flex items-center">
                <Link
                  href={item.href}
                  {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  onClick={() => setMobileOpen(false)}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-lx-accent text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                  data-testid={`nav-${item.href}`}
                >
                  <Icon size={18} className="shrink-0" />
                  {expanded && <span className="truncate">{item.label}</span>}
                </Link>
                {item.href === '/' && expanded && (
                  <button
                    type="button"
                    onClick={() => setProjectsOpen((v) => !v)}
                    aria-expanded={projectsOpen}
                    aria-controls={`nav-projects-tree-${variant}`}
                    aria-label={t('nav.toggleProjects', { defaultValue: 'Show projects' })}
                    data-testid="nav-projects-toggle"
                    className="ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <ChevronDown
                      size={14}
                      className={`transition-transform motion-reduce:transition-none ${projectsOpen ? '' : '-rotate-90'}`}
                    />
                  </button>
                )}
              </div>
              {item.href === '/' &&
                expanded &&
                projectsOpen &&
                (variant === 'desktop' || mobileOpen) && (
                  <div id={`nav-projects-tree-${variant}`}>
                    <ProjectNavTree pathname={pathname} onNavigate={() => setMobileOpen(false)} />
                  </div>
                )}
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-slate-800 px-2 py-3 text-sm">
        {expanded ? (
          <>
            <div className="px-2">
              <p className="text-xs text-slate-300">
                {t('nav.organization', { defaultValue: 'Organization' })}
              </p>
              <p className="truncate font-medium">{orgName}</p>
            </div>
            <Link
              href="/profile"
              onClick={() => setMobileOpen(false)}
              aria-current={isActive('/profile') ? 'page' : undefined}
              data-testid="nav-profile"
              className={`block rounded-lg px-2 py-1.5 transition-colors ${
                isActive('/profile')
                  ? 'bg-lx-accent text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <p className={`text-xs ${isActive('/profile') ? 'text-white/80' : 'text-slate-300'}`}>
                {t('nav.signedIn', { defaultValue: 'Signed in' })}
              </p>
              <p
                className={`truncate font-medium ${isActive('/profile') ? 'text-white' : 'text-slate-100'}`}
              >
                {userName || t('nav.profile', { defaultValue: 'Profile' })}
              </p>
            </Link>
          </>
        ) : (
          <div className="flex justify-center">
            <Link
              href="/profile"
              onClick={() => setMobileOpen(false)}
              aria-label={t('nav.profile', { defaultValue: 'Profile' })}
              aria-current={isActive('/profile') ? 'page' : undefined}
              data-testid="nav-profile"
              title={userName || orgName}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                isActive('/profile')
                  ? 'bg-lx-accent text-white'
                  : 'bg-slate-700 text-white hover:bg-slate-600'
              }`}
            >
              {(userName || orgName || '?').charAt(0).toUpperCase()}
            </Link>
          </div>
        )}
        <p
          data-testid="app-build-version"
          title={buildVersion}
          className={`truncate font-mono text-slate-400 ${
            expanded ? 'px-2 py-0.5 text-[11px]' : 'px-0.5 text-center text-[10px]'
          }`}
        >
          {buildVersion}
        </p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-svh bg-[var(--lx-canvas)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:text-lx-ink focus:shadow dark:focus:bg-lx-surface"
      >
        {t('nav.skipToContent', { defaultValue: 'Skip to content' })}
      </a>
      <aside
        className={`sticky top-0 hidden h-svh shrink-0 overflow-hidden border-r border-slate-800/80 md:block ${expanded ? 'w-56' : 'w-12'} ${pinned ? 'transition-none' : 'transition-[width] duration-200 ease-out motion-reduce:transition-none'}`}
        onMouseEnter={() => {
          if (!pinned) setHovered(true);
        }}
        onMouseLeave={() => {
          if (!pinned) setHovered(false);
        }}
        data-testid="desktop-rail"
        data-expanded={expanded}
      >
        {renderRail('desktop')}
      </aside>

      {/* Mobile drawer */}
      <div
        className={`fixed inset-0 z-50 md:hidden ${mobileOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
        aria-hidden={!mobileOpen}
      >
        <button
          type="button"
          className={`absolute inset-0 bg-slate-950/60 transition-opacity ${
            mobileOpen ? 'opacity-100' : 'opacity-0'
          }`}
          aria-label={t('nav.closeMenu', { defaultValue: 'Close menu' })}
          onClick={() => setMobileOpen(false)}
        />
        <aside
          className={`absolute inset-y-0 left-0 w-[min(18rem,88vw)] shadow-xl transition-transform duration-200 ease-out ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {renderRail('mobile')}
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header
          className="sticky top-0 z-30 flex items-center gap-3 border-b border-lx-line bg-white/90 px-3 py-2.5 backdrop-blur dark:bg-lx-surface"
          data-testid="top-bar"
        >
          {/* Mobile menu trigger */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-lx-line text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover md:hidden"
            aria-label={t('nav.openMenu', { defaultValue: 'Open menu' })}
            aria-expanded={mobileOpen}
          >
            <Menu size={20} />
          </button>

          {/* Command palette slot (compact GitHub-style trigger) */}
          <div
            className="ml-auto flex min-w-0 items-center justify-end sm:flex-none"
            data-testid="command-palette-slot"
          >
            {commandPaletteSlot ?? (
              <CommandPalette orgSlug={orgSlug} isPlatformAdmin={isPlatformAdmin} />
            )}
          </div>

          {/* Readiness badge slot */}
          <div className="shrink-0" data-testid="readiness-badge-slot">
            {readinessBadgeSlot}
          </div>

          <div className="shrink-0">
            <NotificationBell />
          </div>

          <div className="shrink-0">
            <OperationsCenter mode="bell" />
          </div>

          <div className="shrink-0">
            <LanguageSwitcher variant="light" />
          </div>
        </header>

        <main id="main" aria-label="Main content" className="min-h-0 min-w-0 flex-1 pb-16 md:pb-0">
          {children}
        </main>

        {/* Mobile bottom nav */}
        <nav
          className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-around border-t border-lx-line bg-white/95 px-2 py-1.5 backdrop-blur pb-[env(safe-area-inset-bottom)] dark:bg-lx-surface md:hidden"
          data-testid="mobile-bottom-nav"
          aria-label={t('nav.mobileNav', { defaultValue: 'Mobile navigation' })}
        >
          {bottomItems.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className={`flex flex-1 flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium ${
                  active
                    ? 'text-lx-accent-ink'
                    : 'text-slate-500 hover:text-lx-ink dark:text-slate-400'
                }`}
              >
                <Icon size={20} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex flex-1 flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-lx-ink dark:text-slate-400"
            aria-label={t('nav.more', { defaultValue: 'More' })}
            aria-expanded={moreOpen}
          >
            <MoreHorizontal size={20} />
            <span>{t('nav.more', { defaultValue: 'More' })}</span>
          </button>
        </nav>

        {/* More sheet */}
        {moreOpen && (
          <div className="fixed inset-0 z-50 md:hidden" aria-hidden={!moreOpen}>
            <button
              type="button"
              className="absolute inset-0 bg-slate-950/60"
              aria-label={t('nav.closeMenu', { defaultValue: 'Close menu' })}
              onClick={() => setMoreOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-lx-line bg-white p-4 shadow-xl dark:bg-lx-surface">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
              <nav className="space-y-1">
                {nav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      onClick={() => setMoreOpen(false)}
                      className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                    >
                      <Icon size={18} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                <Link
                  href="/profile"
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
                >
                  <User size={18} />
                  <span>{t('nav.profile', { defaultValue: 'Profile' })}</span>
                </Link>
              </nav>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
