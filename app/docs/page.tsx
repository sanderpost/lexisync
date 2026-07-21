import type { Metadata } from 'next';
import { Documentation } from '@/components/documentation';

/** Docs — explicitly indexable */
export const metadata: Metadata = {
  title: 'Documentation',
  description:
    'Developer guide for LexiSync: dashboard, npm CLI, i18next backend, React SDK, CDN (cdn.lexisync.app), and HTTP API.',
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: '/docs',
  },
  openGraph: {
    title: 'Documentation · LexiSync',
    description:
      'Developer guide for LexiSync SaaS: npm, CDN, i18next, React SDK, and API.',
    url: '/docs',
  },
};

export default function DocsPage() {
  return <Documentation />;
}
