import Link from 'next/link';
import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';
import { AuthNav } from '@/components/auth-nav';

/**
 * Light marketing chrome — same canvas/tokens as homepage + dashboard content.
 */
export function MarketingShell({
  children,
  active,
  wide = false,
}: {
  children: ReactNode;
  active?: 'docs' | 'pricing';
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
          isActive ? 'font-medium text-slate-900' : 'text-slate-600 hover:text-sky-700'
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <div className="relative min-h-screen bg-[var(--lx-canvas)] text-[var(--lx-ink)]">
      <div className="pointer-events-none absolute inset-0 lx-grain opacity-80" aria-hidden />
      <header className="sticky top-0 z-20 border-b border-[var(--lx-line)] bg-[var(--lx-canvas)]/90 backdrop-blur">
        <div
          className={`${max} relative mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4`}
        >
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 font-semibold tracking-tight text-slate-900"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--lx-ink)] text-[10px] font-bold text-[var(--lx-canvas)]">
              LX
            </span>
            <span className="truncate">LexiSync</span>
          </Link>
          <nav className="flex max-w-full flex-wrap items-center justify-end gap-2 text-sm sm:gap-4">
            {link('/docs', 'Docs', 'docs', 'hidden sm:inline')}
            {pricing && link('/pricing', 'Pricing', 'pricing', 'hidden sm:inline')}
            <AuthNav variant="light" />
          </nav>
        </div>
      </header>

      <div className={`${max} relative mx-auto px-4 py-8 sm:px-6 sm:py-10`}>{children}</div>

      <footer className="relative mt-8 border-t border-[var(--lx-line)]">
        <div
          className={`${max} mx-auto flex flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:px-6`}
        >
          <div className="flex items-center gap-2 font-medium text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--lx-ink)] text-[9px] font-bold text-[var(--lx-canvas)]">
              LX
            </span>
            LexiSync
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:gap-5">
            <Link href="/docs" className="hover:text-sky-700">
              Docs
            </Link>
            {pricing && (
              <Link href="/pricing" className="hover:text-sky-700">
                Pricing
              </Link>
            )}
            <AuthNav variant="light" showGetStarted={false} />
          </div>
          <p className="text-xs text-slate-400">© {new Date().getFullYear()} LexiSync</p>
        </div>
      </footer>
    </div>
  );
}
