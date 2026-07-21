import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { SettingsView } from '@/components/settings-view';

export default async function SettingsPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/dashboard/settings');
  }
  if (!session.organizationId) redirect('/onboarding/1');

  const [user, org] = await Promise.all([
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
        plan: true,
        apiKey: true,
        publicApiKey: true,
      },
    }),
  ]);

  if (!user || !org) redirect('/login');

  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);

  return (
    <DashboardShell
      orgName={org.name}
      plan={org.plan}
      userName={user.name || user.email}
      isPlatformAdmin={isPlatformAdmin}
    >
      <SettingsView
        userName={user.name || '—'}
        email={user.email}
        providers={user.accounts.map((a) => a.provider).join(', ')}
        secretKey={org.apiKey || ''}
        publicKey={org.publicApiKey || ''}
        orgId={org.id}
        orgName={org.name}
        slug={org.slug}
        plan={org.plan}
      />
    </DashboardShell>
  );
}
