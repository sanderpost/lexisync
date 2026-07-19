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

  const link = (href: string, label: string, key: 'docs' | 'pricing' | 'other') => {
    const isActive = active === key;
    return (
      <Link
        href={href}
        className={
          isActive
            ? 'text-slate-900 font-medium'
            : 'text-slate-600 hover:text-sky-600'
        }
      >
        {label}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className={`${max} mx-auto px-6 py-4 flex items-center justify-between gap-4`}>
          <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
            <span className="w-8 h-8 rounded-lg bg-sky-500 text-white text-xs flex items-center justify-center">
              LX
            </span>
            LexiSync
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            {link('/docs', 'Docs', 'docs')}
            {pricing && link('/pricing', 'Pricing', 'pricing')}
            <Link href="/login" className="text-slate-600 hover:text-sky-600">
              Sign in
            </Link>
            <Link
              href="/login?returnTo=/onboarding/1"
              className="bg-sky-600 hover:bg-sky-500 text-white px-3 py-1.5 rounded-lg font-medium"
            >
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <div className={`${max} mx-auto px-6 py-10`}>{children}</div>

      <footer className="border-t border-slate-200 mt-8">
        <div
          className={`${max} mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-sm text-slate-500`}
        >
          <div className="flex items-center gap-2 font-medium text-slate-700">
            <span className="w-6 h-6 rounded-md bg-sky-500 text-white text-[10px] flex items-center justify-center">
              LX
            </span>
            LexiSync
          </div>
          <div className="flex gap-5">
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
