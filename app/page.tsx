import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { DashboardProjects } from '@/components/dashboard-projects';
import { resolveIsPlatformAdmin } from '@/lib/resolve-admin';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

export default async function HomePage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login');
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [org, user] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      include: { projects: true },
    }),
    prisma.user.findUnique({ where: { id: session.userId } }),
  ]);
  if (!org) redirect('/onboarding/1');
  if (!org.onboardingComplete) redirect(`/onboarding/${org.onboardingStep || 1}`);
  if (user?.disabledAt) redirect('/login?error=account_disabled');

  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);

  return (
    <DashboardShell
      orgName={org.name}
      orgSlug={org.slug}
      userName={user?.name || user?.email || session.email}
      userEmail={user?.email || session.email}
      isPlatformAdmin={isPlatformAdmin}
      projects={org.projects.map((p) => ({
        id: p.id,
        name: p.name,
        orgSlug: org.slug,
      }))}
    >
      <DashboardProjects
        projects={org.projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
        }))}
      />
    </DashboardShell>
  );
}
