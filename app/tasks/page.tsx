import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { MyTasks } from '@/components/my-tasks';

export default async function TasksPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/tasks');
  }
  if (!session.organizationId) redirect('/onboarding/1');

  const [user, org] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true, email: true } }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, slug: true },
    }),
  ]);
  if (!user || !org) redirect('/login');

  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);

  return (
    <DashboardShell
      orgName={org.name}
      orgSlug={org.slug}
      userName={user.name || user.email}
      userEmail={user.email}
      isPlatformAdmin={isPlatformAdmin}
    >
      <MyTasks />
    </DashboardShell>
  );
}
