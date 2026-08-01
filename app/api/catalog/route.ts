import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { requireOrgFromApiKey } from '@/lib/auth';

async function resolveOrgId(req: Request) {
  const org = await requireOrgFromApiKey(req);
  if (org) return org.id;
  const session = await getSession();
  return session.organizationId || null;
}

/** Catalog editor: list keys + translations for a project (working copy). */
export async function GET(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      include: {
        languages: { orderBy: [{ isSource: 'desc' }, { code: 'asc' }] },
        namespaces: {
          include: {
            keys: {
              include: { translations: true },
              orderBy: { identifier: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        },
      },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Sanitize language codes: must be a non-empty BCP-47-ish token
    // (2-3 letters optionally followed by a region). Anything else (an
    // ellipsis from saveMissing, whitespace, empty strings) is dropped.
    const isRealCode = (code: unknown): code is string =>
      typeof code === 'string' && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(code.trim());

    const langCodes = new Set<string>([project.referenceLng || 'en'].filter(isRealCode));
    for (const pl of project.languages) {
      if (isRealCode(pl.code)) langCodes.add(pl.code.trim());
    }
    for (const ns of project.namespaces) {
      for (const key of ns.keys) {
        for (const t of key.translations) {
          if (isRealCode(t.languageCode)) langCodes.add(t.languageCode.trim());
        }
      }
    }

    // Ensure ProjectLanguage rows exist for inferred codes
    for (const code of langCodes) {
      if (!project.languages.some((l) => l.code === code)) {
        await prisma.projectLanguage.upsert({
          where: { projectId_code: { projectId, code } },
          create: {
            projectId,
            code,
            name: code,
            isSource: code === project.referenceLng,
          },
          update: {},
        });
      }
    }

    const languages = await prisma.projectLanguage.findMany({
      where: { projectId },
      orderBy: [{ isSource: 'desc' }, { code: 'asc' }],
    });

    return NextResponse.json({
      project: {
        id: project.id,
        name: project.name,
        referenceLng: project.referenceLng,
      },
      languages: languages.map((l) => ({
        code: l.code,
        name: l.name || l.code,
        isSource: l.isSource || l.code === project.referenceLng,
      })),
      // flat codes for older clients
      languageCodes: languages.map((l) => l.code),
      namespaces: project.namespaces.map((ns) => ({
        name: ns.name,
        keys: ns.keys.map((k) => ({
          id: k.id,
          identifier: k.identifier,
          translations: Object.fromEntries(k.translations.map((t) => [t.languageCode, t.value])),
          meta: Object.fromEntries(
            k.translations.map((t) => [
              t.languageCode,
              {
                origin: t.origin,
                stale: t.stale,
                reviewStatus: t.reviewStatus,
                contentStatus: t.contentStatus,
                currentRevisionId: t.currentRevisionId,
                basedOnSourceRevisionId: t.basedOnSourceRevisionId,
              },
            ]),
          ),
        })),
      })),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/** Upsert one translation in the working copy (translate UI). */
export async function PATCH(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, namespace, identifier, languageCode, value } = body;
    if (!projectId || !namespace || !identifier || !languageCode || value === undefined) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Ensure language is registered
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: languageCode } },
      create: {
        projectId,
        code: languageCode,
        name: languageCode,
        isSource: languageCode === project.referenceLng,
      },
      update: {},
    });

    const session = await getSession();
    const { ensureKey, writeTranslationValue } = await import('@/lib/revisions');
    const { keyId } = await ensureKey(projectId, namespace, identifier);
    const result = await writeTranslationValue({
      projectId,
      keyId,
      languageCode,
      value: String(value),
      origin: 'human',
      referenceLng: project.referenceLng || 'en',
      actor: {
        userId: session.userId || null,
        email: session.email || null,
      },
    });

    const translation = await prisma.translation.findUniqueOrThrow({
      where: { id: result.translationId },
    });

    return NextResponse.json({
      ...translation,
      revisionId: result.revisionId,
      changed: result.changed,
      staleMarked: result.staleMarked,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

/** Add a language to the project catalog. */
export async function POST(req: Request) {
  try {
    const organizationId = await resolveOrgId(req);
    if (!organizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const projectId = body.projectId as string | undefined;
    const codeRaw = (body.code as string | undefined)?.trim().toLowerCase();
    const name = (body.name as string | undefined)?.trim();

    if (!projectId || !codeRaw) {
      return NextResponse.json({ error: 'projectId and code required' }, { status: 400 });
    }
    if (!/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(codeRaw)) {
      return NextResponse.json({ error: 'code must look like en, nl, en-US' }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      include: { organization: { select: { plan: true } } },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const existing = await prisma.projectLanguage.findUnique({
      where: { projectId_code: { projectId, code: codeRaw } },
    });
    if (!existing) {
      const { checkLanguageBudget } = await import('@/lib/write-limits');
      const budget = await checkLanguageBudget(
        projectId,
        organizationId,
        project.organization.plan || 'free',
      );
      if (budget) {
        return NextResponse.json(
          { error: budget.message, code: budget.code },
          { status: budget.status },
        );
      }
    }

    const lang = await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code: codeRaw } },
      create: {
        projectId,
        code: codeRaw,
        name: name || codeRaw,
        isSource: codeRaw === project.referenceLng,
      },
      update: { name: name || undefined },
    });

    return NextResponse.json(
      { code: lang.code, name: lang.name, isSource: lang.isSource },
      { status: 201 },
    );
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
