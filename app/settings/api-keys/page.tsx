import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { OrgApiKeys } from '@/components/org-api-keys';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

export default async function OrgApiKeysPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/settings/api-keys');
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [user, org] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true, email: true },
    }),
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
      <OrgApiKeys />
    </DashboardShell>
  );
}
