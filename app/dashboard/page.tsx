import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { DashboardProjects } from '@/components/dashboard-projects';
import { countOrgKeys, sumOrgStorageBytes } from '@/lib/subscription';
import { PLANS, normalizePlanId } from '@/lib/plans';
import { resolveIsPlatformAdmin } from '@/lib/resolve-admin';

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default async function DashboardPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/dashboard');
  }
  if (!session.organizationId) redirect('/onboarding/1');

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
  const plan = PLANS[normalizePlanId(org.plan)] ?? PLANS.free;
  const [keyCount, storageBytes] = await Promise.all([
    countOrgKeys(org.id),
    sumOrgStorageBytes(org.id),
  ]);
  const canAddProject = org.projects.length < plan.maxProjects;

  return (
    <DashboardShell
      orgName={org.name}
      plan={org.plan}
      userName={user?.name || user?.email || session.email}
      isPlatformAdmin={isPlatformAdmin}
    >
      <DashboardProjects
        projects={org.projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
        }))}
        usage={{
          keys: keyCount,
          maxKeys: plan.maxKeys,
          storage: formatBytes(storageBytes),
          maxStorage: formatBytes(plan.maxStorageBytes),
          projectCount: org.projects.length,
          maxProjects: plan.maxProjects,
        }}
        canAddProject={canAddProject}
      />
    </DashboardShell>
  );
}
