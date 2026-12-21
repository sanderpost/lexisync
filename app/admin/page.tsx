import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { DashboardShell } from '@/components/dashboard-shell';
import { AdminPanel } from '@/components/admin-panel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function loadOverview(admin: { id: string; email: string }) {
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const since7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    usersTotal,
    usersDisabled,
    orgsTotal,
    projectsTotal,
    keysTotal,
    translationsTotal,
    logins30,
    logins7,
    auditLogs,
    aiRuns30,
    aiKeys30,
    cdn30,
    publish30,
    users,
    orgs,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { disabledAt: { not: null } } }),
    prisma.organization.count(),
    prisma.project.count(),
    prisma.key.count(),
    prisma.translation.count(),
    prisma.auditLog.count({
      where: { createdAt: { gte: since30 }, action: 'auth.login.success' },
    }),
    prisma.auditLog.count({
      where: { createdAt: { gte: since7 }, action: 'auth.login.success' },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.aiTranslateRun.count({ where: { createdAt: { gte: since30 } } }),
    prisma.aiTranslateRun.aggregate({
      where: { createdAt: { gte: since30 } },
      _sum: { keysTranslated: true },
    }),
    prisma.cdnDownloadDaily.aggregate({
      where: { day: { gte: since30 } },
      _sum: { hits: true },
    }),
    prisma.publishEvent.count({ where: { createdAt: { gte: since30 } } }),
    prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        email: true,
        name: true,
        isPlatformAdmin: true,
        disabledAt: true,
        lastLoginAt: true,
        createdAt: true,
        accounts: { select: { provider: true } },
        memberships: {
          select: {
            role: true,
            organization: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    }),
    prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        _count: { select: { projects: true, memberships: true } },
      },
    }),
  ]);

  const userIds = users.map((u) => u.id);
  const loginCountMap = new Map<string, number>();
  if (userIds.length > 0) {
    try {
      const loginCounts = await prisma.auditLog.groupBy({
        by: ['actorUserId'],
        where: {
          action: 'auth.login.success',
          actorUserId: { in: userIds },
        },
        _count: true,
      });
      for (const r of loginCounts) {
        if (r.actorUserId) loginCountMap.set(r.actorUserId, r._count);
      }
    } catch {
      /* non-fatal */
    }
  }

  let cdnByDay: { day: string; hits: number }[] = [];
  try {
    const cdnDays = await prisma.cdnDownloadDaily.groupBy({
      by: ['day'],
      where: { day: { gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) } },
      _sum: { hits: true },
      orderBy: { day: 'asc' },
    });
    cdnByDay = cdnDays.map((d) => ({
      day: d.day.toISOString().slice(0, 10),
      hits: d._sum.hits || 0,
    }));
  } catch {
    /* non-fatal */
  }

  return {
    admin: { id: admin.id, email: admin.email },
    stats: {
      usersTotal,
      usersDisabled,
      orgsTotal,
      projectsTotal,
      keysTotal,
      translationsTotal,
      logins7,
      logins30,
      aiRuns30,
      aiKeysTranslated30: aiKeys30._sum.keysTranslated || 0,
      cdnHits30: cdn30._sum.hits || 0,
      publish30,
    },
    cdnByDay,
    auditLogs: auditLogs.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
      meta: (e.meta as Record<string, unknown> | null) ?? null,
    })),
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      isPlatformAdmin: u.isPlatformAdmin,
      disabled: !!u.disabledAt,
      disabledAt: u.disabledAt ? u.disabledAt.toISOString() : null,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
      providers: u.accounts.map((a) => a.provider),
      loginCount: loginCountMap.get(u.id) || 0,
      orgs: u.memberships.map((m) => ({
        role: m.role,
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
      })),
    })),
    organizations: orgs.map((o) => ({
      ...o,
      createdAt: o.createdAt.toISOString(),
    })),
  };
}

export default async function AdminPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/admin');
  }

  if (session.organizationId) {
    const { twoFactorGatePath } = await import('@/lib/two-factor-gate');
    const gate = await twoFactorGatePath(session.userId, session.organizationId);
    if (gate) redirect(gate);
  }

  const admin = await requirePlatformAdmin();
  if (!admin) {
    redirect('/dashboard');
  }

  let orgName = 'Platform';
  let orgSlug = '';
  if (session.organizationId) {
    const org = await prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, slug: true },
    });
    if (org) {
      orgName = org.name;
      orgSlug = org.slug;
    }
  }

  let initialData: Awaited<ReturnType<typeof loadOverview>> | null = null;
  let loadError: string | null = null;
  try {
    initialData = await loadOverview(admin);
  } catch (e) {
    console.error('[admin page] loadOverview', e);
    loadError = e instanceof Error ? e.message : 'Failed to load admin data'; // localized client-side
  }

  return (
    <DashboardShell
      orgName={orgName}
      orgSlug={orgSlug}
      userName={session.name || session.email}
      userEmail={session.email}
      isPlatformAdmin
    >
      <AdminPanel initialData={initialData} initialError={loadError} />
    </DashboardShell>
  );
}
