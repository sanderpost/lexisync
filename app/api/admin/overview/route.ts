import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import { emailsMatch, hardDeleteUser } from '@/lib/delete-account';
import { writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requirePlatformAdmin();
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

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
              organization: { select: { id: true, name: true, plan: true, slug: true } },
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
          plan: true,
          subscriptionStatus: true,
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
      } catch (e) {
        console.error('[admin/overview] loginCounts', e);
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
    } catch (e) {
      console.error('[admin/overview] cdn groupBy', e);
    }

    return NextResponse.json({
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
      auditLogs,
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        isPlatformAdmin: u.isPlatformAdmin,
        disabled: !!u.disabledAt,
        disabledAt: u.disabledAt,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        providers: u.accounts.map((a) => a.provider),
        loginCount: loginCountMap.get(u.id) || 0,
        orgs: u.memberships.map((m) => ({
          role: m.role,
          id: m.organization.id,
          name: m.organization.name,
          plan: m.organization.plan,
          slug: m.organization.slug,
        })),
      })),
      organizations: orgs,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Unknown error';
    console.error('[admin/overview GET]', e);
    return NextResponse.json(
      { error: 'Failed to load admin data', detail: msg },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    const userId = body.userId as string | undefined;
    const action = body.action as string | undefined;
    if (!userId || !action) {
      return NextResponse.json({ error: 'userId and action required' }, { status: 400 });
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (target.id === admin.id) {
      return NextResponse.json(
        { error: 'Cannot modify your own admin account this way' },
        { status: 400 }
      );
    }

    const ip = clientIp(req);
    const userAgent = req.headers.get('user-agent');
    const actor = { actorUserId: admin.id, actorEmail: admin.email, ip, userAgent };

    if (action === 'disable') {
      await prisma.user.update({
        where: { id: userId },
        data: { disabledAt: new Date() },
      });
      await writeAuditLog({
        action: 'user.disable',
        ...actor,
        targetUserId: target.id,
        targetEmail: target.email,
        targetName: target.name,
      });
      return NextResponse.json({ ok: true, disabled: true });
    }
    if (action === 'enable') {
      await prisma.user.update({
        where: { id: userId },
        data: { disabledAt: null },
      });
      await writeAuditLog({
        action: 'user.enable',
        ...actor,
        targetUserId: target.id,
        targetEmail: target.email,
        targetName: target.name,
      });
      return NextResponse.json({ ok: true, disabled: false });
    }
    if (action === 'remove') {
      const confirmEmail = typeof body.confirmEmail === 'string' ? body.confirmEmail : '';
      if (!confirmEmail.trim()) {
        return NextResponse.json(
          { error: 'Type the target user email to confirm permanent deletion' },
          { status: 400 }
        );
      }
      if (!emailsMatch(confirmEmail, target.email)) {
        return NextResponse.json(
          { error: 'Email confirmation does not match the target account' },
          { status: 400 }
        );
      }
      const result = await hardDeleteUser(userId, {
        action: 'account.delete.admin',
        ...actor,
      });
      return NextResponse.json({
        ok: true,
        removed: true,
        deletedOrganizations: result.deletedOrgIds.length,
      });
    }
    if (action === 'make_admin') {
      await prisma.user.update({
        where: { id: userId },
        data: { isPlatformAdmin: true },
      });
      await writeAuditLog({
        action: 'user.make_admin',
        ...actor,
        targetUserId: target.id,
        targetEmail: target.email,
        targetName: target.name,
      });
      return NextResponse.json({ ok: true, isPlatformAdmin: true });
    }
    if (action === 'revoke_admin') {
      await prisma.user.update({
        where: { id: userId },
        data: { isPlatformAdmin: false },
      });
      await writeAuditLog({
        action: 'user.revoke_admin',
        ...actor,
        targetUserId: target.id,
        targetEmail: target.email,
        targetName: target.name,
      });
      return NextResponse.json({ ok: true, isPlatformAdmin: false });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Unknown error';
    console.error('[admin/overview PATCH]', e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
