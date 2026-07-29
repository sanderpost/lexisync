import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireOrgFromApiKey, hasScope, type AuthOrg } from '@/lib/auth';
import { assertValueSize, assertWithinLimits, countOrgKeys } from '@/lib/subscription';
import type { PlanId } from '@/lib/plans';
import { utf8Bytes } from '@/lib/plans';
import { ensureKey, writeTranslationValue } from '@/lib/revisions';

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

/**
 * saveMissing / single-key upsert.
 *
 * Goes through writeTranslationValue so Phase 1 guarantees hold:
 * - TranslationRevision (append-only) + origin/actor
 * - SourceRevision when languageCode === project.referenceLng
 * - targets marked stale + QualityIssue stale_target on source change
 */
export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body as {
      projectId?: string;
      namespace?: string;
      identifier?: string;
      languageCode?: string;
      value?: unknown;
    };

    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const planId = org.plan as PlanId;
    const valueStr = String(value);
    const lng = String(languageCode).toLowerCase();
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

    const projectRef = (project.referenceLng || 'en').toLowerCase();
    const isSourceWrite = lng === projectRef;

    // Reference-language alignment for credential pin (legacy field name sourceLanguage).
    const keyRef = org.sourceLanguage?.toLowerCase?.() || org.sourceLanguage;
    if (keyRef && projectRef && keyRef !== projectRef) {
      return NextResponse.json(
        {
          error: 'referenceLng_mismatch',
          projectReferenceLng: projectRef,
          apiKeyReferenceLng: keyRef,
          hint:
            'Your API key is pinned to "' +
            keyRef +
            '" but the project reference language is "' +
            projectRef +
            '". Align `lexisync` backend `referenceLng` (or deprecated `sourceLng`) to ' +
            projectRef +
            '.',
        },
        { status: 422 },
      );
    }

    // Scoped credentials: enforce source:write vs translation:write.
    // Legacy org.apiKey (legacyKey=true) keeps full write access.
    if (!org.legacyKey) {
      const authOrg = org as AuthOrg;
      if (isSourceWrite) {
        if (!hasScope(authOrg, 'source:write')) {
          return NextResponse.json(
            {
              error: 'Missing scope: source:write',
              hint: 'This write targets the project reference language. Use a key with source:write.',
            },
            { status: 403 },
          );
        }
      } else if (!hasScope(authOrg, 'translation:write')) {
        return NextResponse.json(
          {
            error: 'Missing scope: translation:write',
            hint: 'This write targets a non-reference language. Use a key with translation:write.',
          },
          { status: 403 },
        );
      }
    }

    // Register language if new
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: lng } },
      create: {
        projectId,
        code: lng,
        name: lng,
        isSource: isSourceWrite,
      },
      update: {},
    });

    // Key limit only when creating a new key
    const before = await prisma.key.findFirst({
      where: {
        identifier,
        namespace: { projectId, name: namespace },
      },
      select: { id: true },
    });
    const isNewKey = !before;
    if (isNewKey) {
      const keyCount = await countOrgKeys(org.id);
      const limits = await assertWithinLimits(org.id, planId);
      if (keyCount >= limits.limits.maxKeys) {
        return NextResponse.json({ error: 'Key limit exceeded for your plan' }, { status: 403 });
      }
    }

    const limits = await assertWithinLimits(org.id, planId);
    if (limits.storageBytes + utf8Bytes(valueStr) > limits.limits.maxStorageBytes) {
      return NextResponse.json({ error: 'Storage limit exceeded for your plan' }, { status: 403 });
    }

    const { keyId } = await ensureKey(projectId, namespace, identifier);

    const result = await writeTranslationValue({
      projectId,
      keyId,
      languageCode: lng,
      value: valueStr,
      origin: 'system', // saveMissing / API client upsert
      referenceLng: projectRef,
      actor: { userId: null, email: null },
    });

    const translation = await prisma.translation.findUniqueOrThrow({
      where: { id: result.translationId },
      include: { key: true },
    });

    return NextResponse.json({
      ...translation,
      newKey: isNewKey,
      changed: result.changed,
      revisionId: result.revisionId,
      revision: result.revision,
      sourceRevisionId: result.sourceRevisionId,
      staleMarked: result.staleMarked,
    });
  } catch (e) {
    console.error('[api/translations POST]', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
