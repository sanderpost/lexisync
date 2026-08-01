import type { Metadata } from 'next';
import HomePage from './home-page';

/** Landing — indexable (client UI lives in home-page.tsx) */
export const metadata: Metadata = {
  title: 'LexiSync — Translation management for modern teams',
  description:
    'Manage i18n keys, sync locale files from CI, and ship multilingual apps via CDN. Developer-first TMS.',
  robots: { index: true, follow: true },
  alternates: { canonical: '/' },
};

export default function Page() {
  return <HomePage />;
}
