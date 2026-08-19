import type { Metadata } from 'next';
import { OperationsCenter } from '@/components/operations-center';

/** Private app area — keep out of search indexes */
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {/*
       * Operations Center — slice J mount.
       *
       * Mounted exactly once at the dashboard layout level so every
       * authenticated request goes through the same admin-visibility gate.
       * Non-admin sessions get `null` from the component, so the mount is
       * invisible outside the platform-admin audience.
       */}
      <OperationsCenter />
    </>
  );
}
