import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { CopyField } from '@/components/copy-field';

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

  return (
    <DashboardShell orgName={org.name} plan={org.plan} userName={user.name || user.email}>
      <div className="p-8 max-w-3xl">
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Settings</h1>
        <p className="text-slate-500 mb-10">Account, organization, and API keys.</p>

        <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 shadow-sm">
          <h2 className="font-semibold text-slate-900 mb-4">Signed-in user</h2>
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="text-slate-500">Name</dt>
              <dd className="font-medium">{user.name || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Email</dt>
              <dd className="font-medium">{user.email}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Login providers</dt>
              <dd className="font-medium capitalize">
                {user.accounts.map((a) => a.provider).join(', ') || '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 shadow-sm">
          <h2 className="font-semibold text-slate-900 mb-1">API keys</h2>
          <p className="text-sm text-slate-500 mb-4">
            Use these in the CLI, i18next backend, or REST API. Never commit the secret key.
          </p>
          <div className="space-y-4">
            <CopyField label="Secret key (write)" value={org.apiKey || ''} mono />
            <CopyField label="Public key (read)" value={org.publicApiKey || ''} mono />
            <CopyField label="Organization id" value={org.id} mono />
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <h2 className="font-semibold text-slate-900 mb-4">Organization</h2>
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="text-slate-500">Name</dt>
              <dd className="font-medium">{org.name}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Slug</dt>
              <dd className="font-mono text-slate-700">{org.slug}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Plan</dt>
              <dd className="font-medium capitalize">{org.plan}</dd>
            </div>
          </dl>
        </section>
      </div>
    </DashboardShell>
  );
}
