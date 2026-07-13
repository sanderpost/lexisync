import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LexiSync — Translation management for modern teams',
  description:
    'Manage i18n keys, sync locale files from CI, and ship multilingual apps. A developer-first alternative to heavyweight TMS tools.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}