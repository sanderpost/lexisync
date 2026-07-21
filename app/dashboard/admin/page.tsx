import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { DashboardShell } from '@/components/dashboard-shell';
import { AdminPanel } from '@/components/admin-panel';

export default async function AdminPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/dashboard/admin');
  }

  const admin = await requirePlatformAdmin();
  if (!admin) {
    redirect('/dashboard');
  }

  let orgName = 'Platform';
  let plan = 'admin';
  if (session.organizationId) {
    const org = await prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, plan: true },
    });
    if (org) {
      orgName = org.name;
      plan = org.plan;
    }
  }

  return (
    <DashboardShell orgName={orgName} plan={plan} userName={session.name || session.email} isPlatformAdmin>
      <AdminPanel />
    </DashboardShell>
  );
}
