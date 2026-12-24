import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { DashboardShell } from '@/components/dashboard-shell';
import { SettingsView } from '@/components/settings-view';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ section?: string | string[] }>;
}) {
  const sp = (await searchParams) ?? {};
  const initialSection = typeof sp.section === 'string' ? sp.section : undefined;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/settings');
  }
  if (!session.organizationId) redirect('/onboarding/1');

  if (initialSection === 'api-keys') {
    // UI-09: /settings/api-keys (now /settings?section=api-keys) sent users who must set up
    // two-factor authentication to the setup screen; keep that behaviour for this section.
    const { twoFactorGatePath } = await import('@/lib/two-factor-gate');
    const gate = await twoFactorGatePath(session.userId, session.organizationId);
    if (gate) redirect(gate);
  }

  const [user, org, access] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      include: { accounts: { select: { provider: true } } },
    }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    }),
    loadAccess(session.userId, session.organizationId),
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
      <SettingsView
        orgName={org.name}
        slug={org.slug}
        canManageOrg={access?.can('org.manage') ?? false}
        initialSection={initialSection}
      />
    </DashboardShell>
  );
}
