import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { countOrgKeys, sumOrgStorageBytes } from '@/lib/subscription';
import { PLANS, type PlanId } from '@/lib/plans';
import Link from 'next/link';
import { Plus } from 'lucide-react';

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

  const plan = PLANS[(org.plan as PlanId) || 'free'];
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
    >
      <div className="p-8">
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Projects</h1>
        <p className="text-slate-500 mb-8">
          {keyCount} / {plan.maxKeys} keys · {formatBytes(storageBytes)} /{' '}
          {formatBytes(plan.maxStorageBytes)} storage · {org.projects.length} / {plan.maxProjects}{' '}
          projects
        </p>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-6">
          {org.projects.map((p) => (
            <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <h2 className="font-bold text-lg">{p.name}</h2>
              <p className="text-sm text-slate-500 mt-1">{p.description || 'No description'}</p>
              <p className="text-xs font-mono text-slate-400 mt-4 truncate">ID: {p.id}</p>
              <Link
                href={`/dashboard/projects/${p.id}`}
                className="inline-block mt-4 text-sm font-medium text-sky-600 hover:text-sky-700"
              >
                Translate & publish →
              </Link>
            </div>
          ))}
          {canAddProject ? (
            <Link
              href="/onboarding/4"
              className="border-2 border-dashed border-slate-200 rounded-xl p-8 flex flex-col items-center justify-center text-slate-400 hover:border-sky-300 hover:text-sky-600"
            >
              <Plus className="mb-2" />
              <span className="text-sm font-medium">Add project</span>
            </Link>
          ) : (
            <div className="border-2 border-dashed border-slate-100 rounded-xl p-8 flex flex-col items-center justify-center text-slate-400">
              <span className="text-sm font-medium text-center">
                Free tier: 1 project max
              </span>
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
