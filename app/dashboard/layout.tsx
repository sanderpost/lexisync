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
      {/* Global operations center — bottom-right FAB + drawer. Lives at
       * the dashboard layout level so every dashboard route gets it
       * without each page having to mount it. The component renders
       * nothing until the first poll completes, so no chrome flash. */}
      <OperationsCenter />
    </>
  );
}
