import Link from 'next/link';
import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';

/**
 * Shared light marketing chrome for /docs, /pricing, etc.
 * Matches docs: sticky white header, LX mark, slate-50 page.
 */
export function MarketingShell({
  children,
  active,
  wide = false,
}: {
  children: ReactNode;
  active?: 'docs' | 'pricing';
  /** max-w-6xl vs max-w-5xl content */
  wide?: boolean;
}) {
  const pricing = isPricingEnabled();
  const max = wide ? 'max-w-6xl' : 'max-w-5xl';

  const link = (href: string, label: string, key: 'docs' | 'pricing' | 'other', className = '') => {
    const isActive = active === key;
    return (
      <Link
        href={href}
        className={`${className} ${
          isActive ? 'font-medium text-slate-900' : 'text-slate-600 hover:text-sky-600'
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div
          className={`${max} mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4`}
        >
          <Link href="/" className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500 text-xs text-white">
              LX
            </span>
            <span className="truncate">LexiSync</span>
          </Link>
          <nav className="flex max-w-full flex-wrap items-center justify-end gap-2 text-sm sm:gap-4">
            {link('/docs', 'Docs', 'docs', 'hidden sm:inline')}
            {pricing && link('/pricing', 'Pricing', 'pricing', 'hidden sm:inline')}
            <Link href="/login" className="text-slate-600 hover:text-sky-600">
              Sign in
            </Link>
            <Link
              href="/login?returnTo=/onboarding/1"
              className="whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500"
            >
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <div className={`${max} mx-auto px-4 py-8 sm:px-6 sm:py-10`}>{children}</div>

      <footer className="mt-8 border-t border-slate-200">
        <div
          className={`${max} mx-auto flex flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:px-6`}
        >
          <div className="flex items-center gap-2 font-medium text-slate-700">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500 text-[10px] text-white">
              LX
            </span>
            LexiSync
          </div>
          <div className="flex flex-wrap gap-4 sm:gap-5">
            <Link href="/docs" className="hover:text-sky-600">
              Docs
            </Link>
            {pricing && (
              <Link href="/pricing" className="hover:text-sky-600">
                Pricing
              </Link>
            )}
            <Link href="/login" className="hover:text-sky-600">
              Sign in
            </Link>
          </div>
          <p className="text-xs text-slate-400">© {new Date().getFullYear()} LexiSync</p>
        </div>
      </footer>
    </div>
  );
}
