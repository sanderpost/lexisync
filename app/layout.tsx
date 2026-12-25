import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import './globals.css';
import { I18nInit } from '@/components/i18n-provider';
import { ThemeSync } from '@/components/theme-sync';
import { ACCENT_INIT_SCRIPT, THEME_INIT_SCRIPT } from '@/lib/theme';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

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
    description: 'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LexiSync — Translation management for modern teams',
    description: 'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN.',
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render per request: the Content-Security-Policy nonce (proxy.ts) is only known at request time,
  // and a statically prerendered page would ship scripts without it.
  await connection();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT + ACCENT_INIT_SCRIPT }}
        />
      </head>
      <body className="antialiased min-h-screen bg-lx-canvas text-lx-ink">
        <ThemeSync />
        <I18nInit
          projectId={process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID}
          version={process.env.NEXT_PUBLIC_LEXISYNC_VERSION}
          apiUrl={process.env.NEXT_PUBLIC_APP_URL}
          cdnUrl={process.env.NEXT_PUBLIC_CDN_URL}
          // apiKey MUST stay server-side only — never NEXT_PUBLIC_*
          apiKey={process.env.LEXISYNC_API_KEY}
          saveMissing={process.env.NEXT_PUBLIC_LEXISYNC_SAVE_MISSING === 'true'}
        >
          {children}
        </I18nInit>
      </body>
    </html>
  );
}
