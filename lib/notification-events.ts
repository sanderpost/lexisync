/**
 * P2-07: the events that raise notifications (invite, @mention, finished translate job, failed
 * publish). Each function looks up who should hear about it and calls notify(). They never throw:
 * a failing notification must not break the action that caused it.
 */
import prisma from '@/lib/prisma';
import { can, principalFrom } from '@/lib/permissions';
import { notify } from '@/lib/notifications';
import { notifyTargets } from '@/lib/notification-targets';
import { DEFAULT_REVIEW_QUEUE_THRESHOLD } from '@/lib/notification-types';

/** Names in a comment that mention someone: "@ann" (the part of the address before the @) or "@ann@x.nl". */
export function extractMentions(body: string): string[] {
  const found = new Set<string>();
  const re = /(^|[^\w@.])@([A-Za-z0-9][A-Za-z0-9._+-]*(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)/g;
  for (const m of body.matchAll(re)) found.add(m[2].replace(/[.]+$/, '').toLowerCase());
  return [...found];
}

type Member = { userId: string; email: string };

/**
 * Who a mention names among the members: a full address matches that member, a bare name matches
 * the member whose address starts with it, and only when that is exactly one member.
 */
export function resolveMentions(names: string[], members: Member[]): string[] {
  const ids = new Set<string>();
  for (const name of names) {
    const hits = name.includes('@')
      ? members.filter((m) => m.email.toLowerCase() === name)
      : members.filter((m) => m.email.toLowerCase().split('@')[0] === name);
    if (hits.length === 1) ids.add(hits[0].userId);
  }
  return [...ids];
}

/**
 * A task was assigned. The assignee is told (not the person who assigned it to themselves).
 * Personal, like an invitation: it is not posted to Slack or Teams.
 */
export async function notifyTaskAssigned(opts: {
  organizationId: string;
  projectId: string;
  projectName: string;
  taskId: string;
  assigneeId: string;
  actorUserId: string | null;
  type: 'translate' | 'review';
  languageCode: string;
  deadline: Date;
}) {
  try {
    if (opts.actorUserId && opts.actorUserId === opts.assigneeId) return;
    let actor = '';
    if (opts.actorUserId) {
      const user = await prisma.user.findUnique({
        where: { id: opts.actorUserId },
        select: { name: true, email: true },
      });
      actor = user?.name?.trim() || user?.email || '';
    }
    await notify({
      type: 'task_assigned',
      organizationId: opts.organizationId,
      userIds: [opts.assigneeId],
      params: {
        actor,
        project: opts.projectName,
        language: opts.languageCode,
        taskType: opts.type,
        deadline: opts.deadline.toISOString().slice(0, 10),
        taskId: opts.taskId,
      },
      url: '/projects/' + opts.projectId + '?task=' + opts.taskId,
      dedupe: { param: 'taskId' },
    });
  } catch (e) {
    console.error('[notify] task assigned failed', e instanceof Error ? e.message : e);
  }
}

/** Someone with an existing account was invited: an in-app notice (the email carries the link). */
export async function notifyInvited(opts: {
  userId: string;
  organizationId: string;
  orgName: string;
  inviter: string;
  role: string;
}) {
  return notify({
    type: 'invite',
    organizationId: opts.organizationId,
    userIds: [opts.userId],
    channels: ['in_app'],
    params: { org: opts.orgName, inviter: opts.inviter, role: opts.role },
  });
}

/** A new comment: notify the members it @mentions (never the author). */
export async function notifyMentions(opts: {
  projectId: string;
  organizationId: string;
  body: string;
  authorUserId: string | null;
  authorLabel: string;
  keyIdentifier: string;
  commentId: string;
}) {
  try {
    const names = extractMentions(opts.body);
    if (names.length === 0) return;
    const [project, rows] = await Promise.all([
      prisma.project.findUnique({ where: { id: opts.projectId }, select: { name: true } }),
      prisma.membership.findMany({
        where: { organizationId: opts.organizationId },
        select: { userId: true, user: { select: { email: true } } },
      }),
    ]);
    const ids = resolveMentions(
      names,
      rows.map((r) => ({ userId: r.userId, email: r.user.email })),
    ).filter((id) => id !== opts.authorUserId);
    await notify({
      type: 'mention',
      organizationId: opts.organizationId,
      userIds: ids,
      params: {
        actor: opts.authorLabel,
        key: opts.keyIdentifier,
        project: project?.name ?? '',
        commentId: opts.commentId,
      },
      url: '/projects/' + opts.projectId,
      dedupe: { param: 'commentId' },
    });
  } catch (e) {
    console.error('[notify] mention failed', e instanceof Error ? e.message : e);
  }
}

/**
 * A translate job reached its end: tell whoever started it (jobs without a known starter: nobody)
 * and the Slack/Teams targets that listen to finished jobs.
 */
export async function notifyJobFinished(jobId: string) {
  try {
    const job = await prisma.translateJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        createdById: true,
        organizationId: true,
        projectId: true,
        itemCount: true,
        doneCount: true,
        status: true,
        project: { select: { name: true } },
      },
    });
    if (!job || !['completed', 'partial', 'failed'].includes(job.status)) return;
    // A finished job usually leaves new translations waiting for review.
    void checkReviewQueue(job.projectId);
    const params = {
      project: job.project.name,
      done: job.doneCount,
      total: job.itemCount,
      jobId: job.id,
    };
    const url = '/projects/' + job.projectId;
    // Slack/Teams targets that listen to finished jobs get every job, with or without a starter.
    await notifyTargets({
      type: 'job_done',
      organizationId: job.organizationId,
      params,
      url,
      dedupe: { param: 'jobId' },
    });
    if (!job.createdById) return;
    await notify({
      type: 'job_done',
      organizationId: job.organizationId,
      userIds: [job.createdById],
      params,
      url,
      dedupe: { param: 'jobId' },
    });
  } catch (e) {
    console.error('[notify] job done failed', e instanceof Error ? e.message : e);
  }
}

/** A publish failed: tell the person who started it and the organization's owners and admins. */
export async function notifyPublishFailed(manifestId: string) {
  try {
    const manifest = await prisma.publicationManifest.findUnique({
      where: { id: manifestId },
      select: {
        id: true,
        version: true,
        actorUserId: true,
        projectId: true,
        project: { select: { name: true, organizationId: true } },
      },
    });
    if (!manifest) return;
    const members = await prisma.membership.findMany({
      where: { organizationId: manifest.project.organizationId },
      select: { userId: true, role: true },
    });
    const ids = new Set(
      members.filter((m) => can(principalFrom(m.role), 'org.manage')).map((m) => m.userId),
    );
    if (manifest.actorUserId && members.some((m) => m.userId === manifest.actorUserId)) {
      ids.add(manifest.actorUserId);
    }
    const params = {
      project: manifest.project.name,
      version: manifest.version,
      manifestId: manifest.id,
    };
    const url = '/projects/' + manifest.projectId;
    await notifyTargets({
      type: 'publish_failed',
      organizationId: manifest.project.organizationId,
      params,
      url,
      dedupe: { param: 'manifestId' },
    });
    await notify({
      type: 'publish_failed',
      organizationId: manifest.project.organizationId,
      userIds: [...ids],
      params,
      url,
      dedupe: { param: 'manifestId' },
    });
  } catch (e) {
    console.error('[notify] publish failed', e instanceof Error ? e.message : e);
  }
}

const REVIEW_CHECK_EVERY_MS = 10 * 60 * 1000;
const REVIEW_NOTIFY_EVERY_MS = 24 * 60 * 60 * 1000;
const lastReviewCheck = new Map<string, number>();

/** For tests: forget when projects were last checked. */
export function resetReviewQueueThrottle() {
  lastReviewCheck.clear();
}

/**
 * Review queue over the limit: tell everyone who may review. The queue is the number of
 * unreviewed translations in the project's target languages (empty values do not count). The
 * limit is Project.reviewQueueThreshold, else 25. Checked at most once per 10 minutes per project
 * and process (it counts rows), and a project is announced at most once per 24 hours.
 */
export async function checkReviewQueue(projectId: string, now: Date = new Date()) {
  try {
    const last = lastReviewCheck.get(projectId);
    if (last !== undefined && now.getTime() - last < REVIEW_CHECK_EVERY_MS) return;
    lastReviewCheck.set(projectId, now.getTime());
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, organizationId: true, referenceLng: true, reviewQueueThreshold: true },
    });
    if (!project) return;
    const threshold = project.reviewQueueThreshold ?? DEFAULT_REVIEW_QUEUE_THRESHOLD;
    const count = await prisma.translation.count({
      where: {
        reviewStatus: 'unreviewed',
        value: { not: '' },
        languageCode: { not: project.referenceLng },
        key: { namespace: { projectId } },
      },
    });
    if (count < threshold) return;
    const members = await prisma.membership.findMany({
      where: { organizationId: project.organizationId },
      select: { userId: true, role: true, languages: true },
    });
    const params = { project: project.name, count, threshold, projectId };
    const dedupe = { param: 'projectId', since: new Date(now.getTime() - REVIEW_NOTIFY_EVERY_MS) };
    await notifyTargets({
      type: 'review_queue',
      organizationId: project.organizationId,
      params,
      url: '/projects/' + projectId,
      dedupe,
    });
    await notify({
      type: 'review_queue',
      organizationId: project.organizationId,
      userIds: members
        .filter((m) => can(principalFrom(m.role, m.languages), 'review'))
        .map((m) => m.userId),
      params,
      url: '/projects/' + projectId,
      dedupe,
    });
  } catch (e) {
    console.error('[notify] review queue failed', e instanceof Error ? e.message : e);
  }
}
