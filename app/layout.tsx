import type { Metadata } from 'next';
import './globals.css';
import { AppI18nProvider } from '@/components/i18n-provider';
import { isPricingEnabled } from '@/lib/features';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(/\/$/, '');

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: 'LexiSync — Translation management for modern teams',
    template: '%s · LexiSync',
  },
  description:
    'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN. Developer-first translation management (TMS).',
  applicationName: 'LexiSync',
  keywords: [
    'i18n',
    'localization',
    'translation management',
    'TMS',
    'i18next',
    'CDN translations',
    'lexisync',
  ],
  authors: [{ name: 'LexiSync' }],
  creator: 'LexiSync',
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE,
    siteName: 'LexiSync',
    title: 'LexiSync — Translation management for modern teams',
    description:
      'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LexiSync — Translation management for modern teams',
    description:
      'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN.',
  },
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
