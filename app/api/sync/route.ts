import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';
import { applySyncBatch, flattenLocaleJson } from '@/lib/sync';
import {
  assertBatchValueSizes,
  assertWithinLimits,
} from '@/lib/subscription';
import type { PlanId } from '@/lib/plans';
import { utf8Bytes } from '@/lib/plans';

export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const projectId = body.projectId as string;
    const languageCode = (body.languageCode as string) || 'en';
    const payload = body.data as Record<string, unknown>;

    if (!projectId || !payload) {
      return NextResponse.json({ error: 'projectId and data required' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const planId = (await import('@/lib/billing')).effectivePlanId(org);
    const entries = flattenLocaleJson(payload, languageCode);
    const sizeErr = assertBatchValueSizes(
      entries.map((e) => e.value),
      planId
    );
    if (sizeErr) {
      return NextResponse.json({ error: sizeErr }, { status: 413 });
    }

    const batchBytes = entries.reduce((s, e) => s + utf8Bytes(e.value), 0);
    const limits = await assertWithinLimits(org.id, planId);
    if (limits.keyCount + entries.length > limits.limits.maxKeys) {
      return NextResponse.json({ error: 'Key limit exceeded for your plan' }, { status: 403 });
    }
    if (limits.storageBytes + batchBytes > limits.limits.maxStorageBytes) {
      return NextResponse.json(
        {
          error: `Storage limit exceeded (${limits.storageBytes} + ${batchBytes} > ${limits.limits.maxStorageBytes} bytes)`,
        },
        { status: 403 }
      );
    }

    const result = await applySyncBatch(projectId, entries);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}
