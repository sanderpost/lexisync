import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey } from '@/lib/auth';
import { assertValueSize, assertWithinLimits, countOrgKeys } from '@/lib/subscription';
import type { PlanId } from '@/lib/plans';
import { utf8Bytes } from '@/lib/plans';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    const namespace = searchParams.get('namespace');
    const language = searchParams.get('language') || 'en';

    if (!projectId || !namespace) {
      return NextResponse.json({ error: 'Missing projectId or namespace' }, { status: 400 });
    }

    const ns = await prisma.namespace.findFirst({
      where: { projectId, name: namespace },
    });
    if (!ns) {
      return NextResponse.json([]);
    }

    const translations = await prisma.translation.findMany({
      where: {
        languageCode: language,
        key: { namespaceId: ns.id },
      },
      include: { key: true },
      orderBy: { key: { identifier: 'asc' } },
    });

    return NextResponse.json(translations);
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body;

    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const planId = org.plan as PlanId;
    const valueStr = String(value);
    const sizeErr = assertValueSize(valueStr, planId);
    if (sizeErr) {
      return NextResponse.json({ error: sizeErr }, { status: 413 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Source-language alignment: /api/translations is the saveMissing path,
    // which by convention writes into the project's source language. We
    // accept writes in other languages too (CLI translation files may want
    // to push multi-language files in one request), but the source-key
    // contract is: if the api key is pinned to a specific source language,
    // the key's primary write target must match the project's source
    // language. Mismatch = mis-configured client, surface a clear error.
    const keySourceLng = org.sourceLanguage;
    const projectSourceLng = project.sourceLanguage;
    if (keySourceLng && projectSourceLng && keySourceLng !== projectSourceLng) {
      return NextResponse.json(
        {
          error: 'sourceLanguage_mismatch',
          projectSourceLanguage: projectSourceLng,
          apiKeySourceLanguage: keySourceLng,
          hint:
            'Your API key is pinned to "' +
            keySourceLng +
            '" but the project uses "' +
            projectSourceLng +
            '". Update the key in /dashboard/settings/keys or align lexisync backend sourceLng to ' +
            projectSourceLng +
            '.',
        },
        { status: 422 },
      );
    }

    let ns = await prisma.namespace.findFirst({
      where: { projectId, name: namespace },
    });
    if (!ns) {
      ns = await prisma.namespace.create({
        data: { name: namespace, projectId },
      });
    }

    let key = await prisma.key.findFirst({
      where: { namespaceId: ns.id, identifier },
    });
    const isNewKey = !key;
    if (!key) {
      const keyCount = await countOrgKeys(org.id);
      const limits = await assertWithinLimits(org.id, planId);
      if (keyCount >= limits.limits.maxKeys) {
        return NextResponse.json({ error: 'Key limit exceeded for your plan' }, { status: 403 });
      }
      key = await prisma.key.create({
        data: { identifier, namespaceId: ns.id },
      });
    }

    const limits = await assertWithinLimits(org.id, planId);
    if (limits.storageBytes + utf8Bytes(valueStr) > limits.limits.maxStorageBytes) {
      return NextResponse.json({ error: 'Storage limit exceeded for your plan' }, { status: 403 });
    }

    const translation = await prisma.translation.upsert({
      where: {
        keyId_languageCode: {
          keyId: key.id,
          languageCode,
        },
      },
      update: { value: valueStr },
      create: {
        keyId: key.id,
        languageCode,
        value: valueStr,
      },
    });

    return NextResponse.json({ ...translation, newKey: isNewKey });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
