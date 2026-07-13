'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CreditCard, LayoutGrid, BookOpen } from 'lucide-react';

export function DashboardShell({
  children,
  orgName,
  plan,
}: {
  children: React.ReactNode;
  orgName: string;
  plan: string;
}) {
  const pathname = usePathname();

  const nav = [
    { href: '/dashboard', label: 'Projects', icon: LayoutGrid },
    { href: '/dashboard/billing', label: 'Billing', icon: CreditCard },
    { href: '/docs', label: 'Docs', icon: BookOpen },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="w-64 bg-slate-900 text-white p-6 flex flex-col">
        <Link href="/" className="text-xl font-bold mb-10 flex items-center gap-2">
          <span className="w-8 h-8 bg-sky-500 rounded-lg flex items-center justify-center text-xs">LX</span>
          LexiSync
        </Link>
        <nav className="space-y-1 flex-1">
          {nav.map((item) => {
            const active = pathname === item.href;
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
        <div className="pt-6 border-t border-slate-800 text-sm">
          <p className="text-slate-400 text-xs">Organization</p>
          <p className="font-medium truncate">{orgName}</p>
          <p className="text-slate-500 text-xs mt-1 capitalize">{plan} plan</p>
        </div>
      </aside>
      <main className="flex-1">{children}</main>
    </div>
  );
}