import type { Metadata } from 'next';
import './globals.css';
import { AppI18nProvider } from '@/components/i18n-provider';
import { isPricingEnabled } from '@/lib/features';

export const metadata: Metadata = {
  title: 'LexiSync — Translation management for modern teams',
  description:
    'Manage i18n keys, sync locale files from CI, and ship multilingual apps. A developer-first alternative to heavyweight TMS tools.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const pricing = isPricingEnabled();
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased min-h-screen">
        <AppI18nProvider pricingEnabled={pricing}>{children}</AppI18nProvider>
      </body>
    </html>
  );
}
