'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BookOpen, CreditCard, KeyRound, LayoutGrid, LogOut, Menu, Shield, X } from 'lucide-react';
import { LanguageSwitcher } from '@/components/i18n-provider';
import { usePricingEnabled } from '@/lib/features';
import { useTranslation } from 'react-i18next';

export function DashboardShell({
  children,
  orgName,
  plan,
  userName,
  isPlatformAdmin = false,
}: {
  children: React.ReactNode;
  orgName: string;
  plan: string;
  userName?: string;
  isPlatformAdmin?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation('dashboard');
  const pricingEnabled = usePricingEnabled();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close drawer on navigation / resize to desktop
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onResize = () => {
      if (window.matchMedia('(min-width: 768px)').matches) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const nav = [
    {
      href: '/dashboard',
      label: t('nav.projects', { defaultValue: 'Projects' }),
      icon: LayoutGrid,
    },
    {
      href: '/dashboard/settings',
      label: t('nav.apiKeys', { defaultValue: 'API keys' }),
      icon: KeyRound,
    },
    ...(pricingEnabled
      ? [
          {
            href: '/dashboard/billing',
            label: t('nav.billing', { defaultValue: 'Billing' }),
            icon: CreditCard,
          },
        ]
      : []),
    ...(isPlatformAdmin
      ? [
          {
            href: '/dashboard/admin',
            label: t('nav.admin', { defaultValue: 'Admin' }),
            icon: Shield,
          },
        ]
      : []),
    { href: '/docs', label: t('nav.docs', { defaultValue: 'Docs' }), icon: BookOpen },
  ];

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const sidebar = (
    <div className="flex h-full max-h-svh flex-col overflow-hidden bg-slate-900 text-white">
      <div className="flex shrink-0 items-center justify-between p-4 sm:p-6 pb-0">
        <Link
          href="/"
          className="flex items-center gap-2 text-xl font-bold"
          onClick={() => setMobileOpen(false)}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-xs font-bold tracking-tight">
            LX
          </span>
          {t('brand', { defaultValue: 'LexiSync' })}
        </Link>
        <button
          type="button"
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label={t('nav.closeMenu', { defaultValue: 'Close menu' })}
        >
          <X size={20} />
        </button>
      </div>
      <div className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-6">
        <LanguageSwitcher variant="dark" />
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
        {nav.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                active ? 'bg-sky-600' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon size={18} className="shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="shrink-0 space-y-3 border-t border-slate-800 px-4 py-4 text-sm sm:px-6 sm:py-6">
        <div>
          <p className="text-xs text-slate-400">
            {t('nav.organization', { defaultValue: 'Organization' })}
          </p>
          <p className="truncate font-medium">{orgName}</p>
          <p className="mt-1 text-xs text-slate-500">
            {t('nav.plan', { defaultValue: '{{plan}} plan', plan })}
          </p>
        </div>
        {userName && (
          <div>
            <p className="text-xs text-slate-400">
              {t('nav.signedIn', { defaultValue: 'Signed in' })}
            </p>
            <p className="truncate font-medium text-slate-200">{userName}</p>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          className="flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white"
        >
          <LogOut size={14} /> {t('nav.signOut', { defaultValue: 'Sign out' })}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-svh bg-[var(--lx-canvas)]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-svh max-h-svh w-64 shrink-0 overflow-hidden border-r border-slate-800/80 md:block">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      <div
        className={`fixed inset-0 z-50 md:hidden ${mobileOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
        aria-hidden={!mobileOpen}
      >
        <button
          type="button"
          className={`absolute inset-0 bg-slate-900/50 transition-opacity ${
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
          {sidebar}
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200/80 bg-white/90 px-3 py-2.5 backdrop-blur md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            aria-label={t('nav.openMenu', { defaultValue: 'Open menu' })}
            aria-expanded={mobileOpen}
          >
            <Menu size={20} />
          </button>
          <Link
            href="/dashboard"
            className="flex min-w-0 items-center gap-2 font-semibold text-slate-900"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500 text-[10px] text-white">
              LX
            </span>
            <span className="truncate">{t('brand', { defaultValue: 'LexiSync' })}</span>
          </Link>
          <div className="ml-auto shrink-0">
            <LanguageSwitcher variant="light" />
          </div>
        </header>

        <main className="min-h-0 min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
