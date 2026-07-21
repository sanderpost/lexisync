'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, CreditCard, KeyRound, LayoutGrid, LogOut, Shield } from 'lucide-react';
import { LanguageSwitcher, useAppT, usePricingEnabled } from '@/components/i18n-provider';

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
  const t = useAppT();
  const pricingEnabled = usePricingEnabled();

  const nav = [
    { href: '/dashboard', label: t('nav.projects'), icon: LayoutGrid },
    { href: '/dashboard/settings', label: t('nav.apiKeys'), icon: KeyRound },
    ...(pricingEnabled
      ? [{ href: '/dashboard/billing', label: t('nav.billing'), icon: CreditCard }]
      : []),
    ...(isPlatformAdmin
      ? [{ href: '/dashboard/admin', label: 'Admin', icon: Shield }]
      : []),
    { href: '/docs', label: t('nav.docs'), icon: BookOpen },
  ];

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Viewport-locked sidebar: does not grow with long main content */}
      <aside className="w-64 shrink-0 bg-slate-900 text-white flex flex-col sticky top-0 h-svh max-h-svh overflow-hidden">
        <div className="p-6 pb-0 flex items-center justify-between shrink-0">
          <Link href="/" className="text-xl font-bold flex items-center gap-2">
            <span className="w-8 h-8 bg-sky-500 rounded-lg flex items-center justify-center text-xs">
              LX
            </span>
            {t('brand')}
          </Link>
        </div>
        <div className="px-6 pt-6 shrink-0">
          <LanguageSwitcher variant="dark" />
        </div>
        <nav className="flex-1 min-h-0 overflow-y-auto px-6 py-6 space-y-1">
          {nav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                  active ? 'bg-sky-600' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="shrink-0 px-6 py-6 border-t border-slate-800 text-sm space-y-3">
          <div>
            <p className="text-slate-400 text-xs">{t('nav.organization')}</p>
            <p className="font-medium truncate">{orgName}</p>
            <p className="text-slate-500 text-xs mt-1">{t('nav.plan', { plan })}</p>
          </div>
          {userName && (
            <div>
              <p className="text-slate-400 text-xs">{t('nav.signedIn')}</p>
              <p className="font-medium truncate text-slate-200">{userName}</p>
            </div>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-2 text-slate-400 hover:text-white text-xs font-medium"
          >
            <LogOut size={14} /> {t('nav.signOut')}
          </button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 min-h-svh">{children}</main>
    </div>
  );
}
