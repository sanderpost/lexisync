import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { normalizeRole } from '@/lib/permissions';
import { twoFactorGatePath } from '@/lib/two-factor-gate';
import { DashboardShell } from '@/components/dashboard-shell';
import { ProfileView } from '@/components/profile-view';

export default async function ProfilePage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/profile');
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [user, org, membership] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true, email: true },
    }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, slug: true },
    }),
    prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: session.userId,
          organizationId: session.organizationId,
        },
      },
      select: { role: true },
    }),
  ]);

  if (!user || !org) redirect('/login');

  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);
  const role = normalizeRole(membership?.role) ?? 'viewer';

  return (
    <DashboardShell
      orgName={org.name}
      orgSlug={org.slug}
      userName={user.name || user.email}
      userEmail={user.email}
      isPlatformAdmin={isPlatformAdmin}
    >
      <ProfileView name={user.name} email={user.email} orgName={org.name} role={role} />
    </DashboardShell>
  );
}
