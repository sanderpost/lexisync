import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { forbidden, type Access } from '@/lib/authz';
import { validateProject, languageStatusSummary, diffSincePublication } from '@/lib/quality';
import { applyReview, type ReviewAction } from '@/lib/review';
import { previewBulk, runBulk, type BulkAction } from '@/lib/bulk';
import { parseQualityConfig } from '@/lib/quality-config';
import { isWebhookEvent } from '@/lib/webhook-events';
import { randomBytes } from 'crypto';
import { checkProjectWebhookUrl } from '@/lib/safe-webhook';

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const projectId = sp.get('projectId');
    const op = sp.get('op') || 'status';
    if (!projectId) return NextResponse.json({ error: 'projectId required' }, { status: 400 });

    const auth = await requireSessionProject(
      projectId,
      op === 'webhooks' ? 'project.manage' : 'read',
    );
    if ('error' in auth && !('project' in auth)) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { project } = auth as {
      project: {
        id: string;
        organizationId: string;
        autoTranslateConfig: unknown;
        styleGuide: unknown;
        qualityConfig?: unknown;
        updatedAt?: Date;
      };
    };

    if (op === 'fast_status') {
      // Cheap read-only status for the Quality panel top bar.
      const { qualityStatusSummaryFast } = await import('@/lib/quality');
      const summary = await qualityStatusSummaryFast(projectId);
      return NextResponse.json(summary, {
        headers: {
          'Cache-Control': 'private, max-age=15, stale-while-revalidate=120',
        },
      });
    }

    if (op === 'bulk_preview') {
      // UX-03: read-only preview of the rows matching the bulk (language, origin) filter.
      const languageCode = sp.get('language') || sp.get('languageCode') || undefined;
      const origin = sp.get('origin') || undefined;
      const preview = await previewBulk(projectId, { languageCode, origin });
      return NextResponse.json(preview);
    }

    if (op === 'status') {
      const language = sp.get('language') || undefined;
      const summary = await languageStatusSummary(projectId);
      if (language) {
        const row = summary.languages.find((l) => l.language === language);
        if (!row) return NextResponse.json({ error: 'Language not found' }, { status: 404 });
        return NextResponse.json({
          referenceLng: summary.referenceLng,
          language: row,
          ready: row.ready,
        });
      }
      return NextResponse.json(summary);
    }

    if (op === 'issues') {
      const status = sp.get('status') || 'open';
      const severity = sp.get('severity') || undefined;
      const language = sp.get('language') || undefined;
      const code = sp.get('code') || undefined;
      const namespace = sp.get('namespace') || undefined;
      // Slice E — cursor pagination on issues (default 50, max 200).
      // Cursor is the issue id; we order by id desc so a stable walk matches.
      const limit = Math.max(1, Math.min(200, Number(sp.get('limit') || 50)));
      const cursor = sp.get('cursor')?.trim() || '';
      const issueCursor = cursor ? { id: cursor } : undefined;
      const issues = await prisma.qualityIssue.findMany({
        where: {
          projectId,
          ...(status !== 'all' ? { status } : {}),
          ...(severity ? { severity } : {}),
          ...(language ? { languageCode: language } : {}),
          ...(code ? { code } : {}),
        },
        orderBy: [{ id: 'desc' }],
        ...(issueCursor ? { cursor: issueCursor, skip: 1 } : {}),
        take: limit + 1, // +1 sentinel
        include: {
          key: { include: { namespace: { select: { name: true } } } },
        },
      });
      let filtered = issues;
      if (namespace) {
        filtered = issues.filter((i) => i.key?.namespace?.name === namespace);
      }
      let nextCursor: string | null = null;
      let visible = filtered;
      if (filtered.length > limit) {
        visible = filtered.slice(0, limit);
        const last = visible[visible.length - 1];
        nextCursor = last ? last.id : null;
      }
      return NextResponse.json({
        issues: visible.map((i) => ({
          id: i.id,
          code: i.code,
          severity: i.severity,
          message: i.message,
          status: i.status,
          languageCode: i.languageCode,
          keyId: i.keyId,
          namespace: i.key?.namespace?.name || (i.meta as { namespace?: string } | null)?.namespace,
          identifier: i.key?.identifier || (i.meta as { identifier?: string } | null)?.identifier,
          meta: i.meta,
          createdAt: i.createdAt.toISOString(),
          resolvedAt: i.resolvedAt?.toISOString() || null,
        })),
        nextCursor,
      });
    }

    if (op === 'diff') {
      const since = sp.get('since') || 'production';
      const diff = await diffSincePublication(projectId, since);
      return NextResponse.json({
        ...diff,
        counts: {
          added: diff.added.length,
          removed: diff.removed.length,
          changed: diff.changed.length,
        },
      });
    }

    if (op === 'webhooks') {
      const rows = await prisma.webhookEndpoint.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
      });
      return NextResponse.json({
        webhooks: rows.map((r) => ({
          id: r.id,
          url: r.url,
          events: r.events,
          enabled: r.enabled,
          hasSecret: Boolean(r.secret),
          createdAt: r.createdAt.toISOString(),
        })),
      });
    }

    if (op === 'config') {
      return NextResponse.json({
        qualityConfig: parseQualityConfig(project.qualityConfig),
        raw: project.qualityConfig,
      });
    }

    return NextResponse.json({ error: `Unknown op ${op}` }, { status: 400 });
  } catch (e) {
    console.error('[api/quality GET]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    const projectId = String(body.projectId || '');
    const op = String(body.op || '');
    if (!projectId || !op) {
      return NextResponse.json({ error: 'projectId and op required' }, { status: 400 });
    }

    const auth = await requireSessionProject(
      projectId,
      op === 'issue_status'
        ? 'review'
        : op === 'config_save' || op === 'webhook_create' || op === 'webhook_delete'
          ? 'project.manage'
          : 'read',
    );
    if ('error' in auth && !('project' in auth)) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { actor, access } = auth as unknown as {
      actor: { userId: string | null; email: string | null; userEmail: string | null };
      access: Access;
    };

    if (op === 'check') {
      const languages = Array.isArray(body.languages) ? (body.languages as string[]) : undefined;
      const version = typeof body.version === 'string' ? body.version : undefined;
      const report = await validateProject(projectId, {
        languages,
        version,
        persist: body.persist !== false,
      });
      return NextResponse.json({
        ready: report.ready,
        checked: report.checked,
        referenceLng: report.referenceLng,
        byCode: report.byCode,
        byLanguage: report.byLanguage,
        blockingCount: report.blocking.length,
        blocking: report.blocking.slice(0, 100),
        issues: report.issues.slice(0, 300),
        config: report.config,
      });
    }

    if (op === 'review') {
      const action = body.action as ReviewAction;
      if (!['approve', 'reject', 'reopen', 'edit_and_approve'].includes(action)) {
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
      }
      // Reviewers work in their own languages only (P2-02).
      const reviewLng =
        typeof body.languageCode === 'string'
          ? body.languageCode
          : typeof body.translationId === 'string'
            ? (
                await prisma.translation.findUnique({
                  where: { id: body.translationId },
                  select: { languageCode: true },
                })
              )?.languageCode
            : undefined;
      if (!(reviewLng ? access.can('review', reviewLng) : access.canAll('review'))) {
        return forbidden();
      }
      let keyId = typeof body.keyId === 'string' ? body.keyId : undefined;
      if (!keyId && typeof body.identifier === 'string') {
        const nsName = typeof body.namespace === 'string' ? body.namespace : 'common';
        const key = await prisma.key.findFirst({
          where: {
            identifier: body.identifier,
            namespace: { projectId, name: nsName },
          },
          select: { id: true },
        });
        if (!key) return NextResponse.json({ error: 'Key not found' }, { status: 404 });
        keyId = key.id;
      }
      try {
        const result = await applyReview({
          projectId,
          action,
          translationId: typeof body.translationId === 'string' ? body.translationId : undefined,
          keyId,
          languageCode: typeof body.languageCode === 'string' ? body.languageCode : undefined,
          value: typeof body.value === 'string' ? body.value : undefined,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
          actor: { userId: actor.userId, email: actor.email },
        });
        return NextResponse.json(result);
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : 'Review failed' },
          { status: 400 },
        );
      }
    }

    if (op === 'bulk') {
      const action = body.action as BulkAction;
      const filter = (body.filter || {}) as {
        languageCode?: string;
        namespace?: string;
        origin?: string;
        reviewStatus?: string;
        stale?: boolean;
        keyIds?: string[];
      };
      const bulkNeed = ['approve', 'reject', 'reopen'].includes(String(action))
        ? 'review'
        : 'translate';
      const bulkLng = typeof filter.languageCode === 'string' ? filter.languageCode : undefined;
      if (!(bulkLng ? access.can(bulkNeed, bulkLng) : access.canAll(bulkNeed))) return forbidden();
      try {
        const result = await runBulk({
          projectId,
          action,
          filter,
          origin: typeof body.origin === 'string' ? body.origin : undefined,
          limit: typeof body.limit === 'number' ? body.limit : 500,
          actor: {
            userId: actor.userId,
            email: actor.email,
            userEmail: actor.userEmail,
          },
        });
        return NextResponse.json(result);
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : 'Bulk failed' },
          { status: 400 },
        );
      }
    }

    if (op === 'issue_status') {
      const id = String(body.id || '');
      const status = String(body.status || '');
      if (!id || !['open', 'resolved', 'ignored'].includes(status)) {
        return NextResponse.json({ error: 'id and status required' }, { status: 400 });
      }
      const issue = await prisma.qualityIssue.findFirst({ where: { id, projectId } });
      if (!issue) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const updated = await prisma.qualityIssue.update({
        where: { id },
        data: {
          status,
          resolvedAt: status === 'open' ? null : new Date(),
        },
      });
      return NextResponse.json({ id: updated.id, status: updated.status });
    }

    if (op === 'config_save') {
      const qualityConfig = body.qualityConfig;
      if (!qualityConfig || typeof qualityConfig !== 'object') {
        return NextResponse.json({ error: 'qualityConfig object required' }, { status: 400 });
      }
      const updated = await prisma.project.update({
        where: { id: projectId },
        data: { qualityConfig: qualityConfig as object },
      });
      return NextResponse.json({
        qualityConfig: parseQualityConfig(updated.qualityConfig),
      });
    }

    if (op === 'webhook_create') {
      const url = String(body.url || '');
      // Same rules as the send-time SSRF guard, without a lookup (DEV-32).
      const urlCheck = checkProjectWebhookUrl(url);
      if (!urlCheck.ok) {
        return NextResponse.json({ error: urlCheck.message, code: urlCheck.code }, { status: 400 });
      }
      const events = Array.isArray(body.events)
        ? (body.events as string[]).filter(isWebhookEvent)
        : ['publish'];
      if (!events.length) {
        return NextResponse.json({ error: 'events required' }, { status: 400 });
      }
      const secret =
        typeof body.secret === 'string' && body.secret
          ? body.secret
          : randomBytes(16).toString('hex');
      const row = await prisma.webhookEndpoint.create({
        data: { projectId, url, events, secret, enabled: true },
      });
      return NextResponse.json({
        id: row.id,
        url: row.url,
        events: row.events,
        secret,
        enabled: row.enabled,
      });
    }

    if (op === 'webhook_delete') {
      const id = String(body.id || '');
      if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
      await prisma.webhookEndpoint.deleteMany({ where: { id, projectId } });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: `Unknown op ${op}` }, { status: 400 });
  } catch (e) {
    console.error('[api/quality POST]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
