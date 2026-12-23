import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accessForKey, forbidden } from '@/lib/access';
import { requireOrgFromApiKey, hasScope, type AuthOrg } from '@/lib/auth';
import { utf8Bytes } from '@/lib/limits';
import { ensureKey, writeTranslationValue } from '@/lib/revisions';
import {
  assertOpenRelease,
  attachKeysToReleaseAndNewerOpen,
  optionalReleaseName,
} from '@/lib/source-releases';
import { legacyReleaseErrorResponse, releaseFromRequest } from '@/lib/source-releases-http';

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

    const valueStr = String(value);
    const lng = String(languageCode).toLowerCase();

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

    // P2-02: the role of the member behind the key. Source text and new keys are for whoever may
    // edit keys; other languages for their translators.
    const access = accessForKey(org);
    if (isSourceWrite ? !access.can('keys.write') : !access.can('translate', lng)) {
      return forbidden(isSourceWrite ? undefined : 'Not allowed in language ' + lng);
    }
    if (!access.can('keys.write')) {
      const known = await prisma.key.findFirst({
        where: { identifier, namespace: { projectId, name: namespace } },
        select: { id: true },
      });
      if (!known) return forbidden();
    }

    // SR-03: optional release targeting (body `release` or `?release=`). Validate before mutating.
    let release: string | undefined;
    try {
      release = optionalReleaseName(releaseFromRequest(req, body as Record<string, unknown>));
      if (release) await assertOpenRelease(projectId, release);
    } catch (e) {
      return legacyReleaseErrorResponse(e);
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

    let releaseInfo: Record<string, unknown> | undefined;
    if (release) {
      try {
        const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, [keyId]);
        releaseInfo = { release, releaseTargets: attached.releases };
      } catch (e) {
        return legacyReleaseErrorResponse(e);
      }
    }

    return NextResponse.json({
      ...translation,
      ...(releaseInfo ?? {}),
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
