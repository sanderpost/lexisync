'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, CreditCard, KeyRound, LayoutGrid, LogOut } from 'lucide-react';

const pricingEnabled =
  process.env.NEXT_PUBLIC_FEATURE_PRICING === 'true' ||
  process.env.NEXT_PUBLIC_FEATURE_PRICING === '1' ||
  process.env.NEXT_PUBLIC_FEATURE_PRICING === 'on';

export function DashboardShell({
  children,
  orgName,
  plan,
  userName,
}: {
  children: React.ReactNode;
  orgName: string;
  plan: string;
  userName?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const nav = [
    { href: '/dashboard', label: 'Projects', icon: LayoutGrid },
    { href: '/dashboard/settings', label: 'API keys', icon: KeyRound },
    ...(pricingEnabled
      ? [{ href: '/dashboard/billing', label: 'Billing', icon: CreditCard }]
      : []),
    { href: '/docs', label: 'Docs', icon: BookOpen },
  ];

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="w-64 bg-slate-900 text-white p-6 flex flex-col">
        <Link href="/" className="text-xl font-bold mb-10 flex items-center gap-2">
          <span className="w-8 h-8 bg-sky-500 rounded-lg flex items-center justify-center text-xs">
            LX
          </span>
          LexiSync
        </Link>
        <nav className="space-y-1 flex-1">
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
        <div className="pt-6 border-t border-slate-800 text-sm space-y-3">
          <div>
            <p className="text-slate-400 text-xs">Organization</p>
            <p className="font-medium truncate">{orgName}</p>
            <p className="text-slate-500 text-xs mt-1 capitalize">{plan} plan</p>
          </div>
          {userName && (
            <div>
              <p className="text-slate-400 text-xs">Signed in</p>
              <p className="font-medium truncate text-slate-200">{userName}</p>
            </div>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-2 text-slate-400 hover:text-white text-xs font-medium"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1">{children}</main>
    </div>
  );
}
