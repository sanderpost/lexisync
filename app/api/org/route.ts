import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, requireSessionAccess } from '@/lib/authz';
import { getLimits, isUnlimited, limitMessage } from '@/lib/limits';
import { validateOrgSlug } from '@/lib/org-slug';

const SLUG_ERROR_MESSAGES = {
  required: 'Organization slug is required.',
  too_short: 'Organization slug must be at least 2 characters.',
  too_long: 'Organization slug must be at most 63 characters.',
  invalid_format:
    'Organization slug may only contain lowercase letters, numbers, and single hyphens.',
} as const;

export async function GET() {
  const auth = await requireSessionAccess('read');
  if ('error' in auth) return auth.error;
  const orgId = auth.organizationId;

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    include: {
      projects: {
        include: {
          _count: { select: { namespaces: true } },
        },
      },
    },
  });
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const keyCount = await prisma.key.count({
    where: { namespace: { project: { organizationId: orgId } } },
  });

  return NextResponse.json({
    ...org,
    // Keys are stored hashed (P1-09); expose previews only.
    apiKey: org.apiKeyPreview,
    publicApiKey: org.publicApiKey ? org.publicApiKeyPreview : null,
    stats: { keyCount },
  });
}

export async function PATCH(req: Request) {
  const auth = await requireSessionAccess('read');
  if ('error' in auth) return auth.error;
  const orgId = auth.organizationId;

  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.onboardingStep === 'number') data.onboardingStep = body.onboardingStep;
  if (typeof body.onboardingComplete === 'boolean')
    data.onboardingComplete = body.onboardingComplete;
  if (typeof body.name === 'string') {
    // The name belongs to the organization; the onboarding fields to whoever is going through it.
    if (!auth.access.can('org.manage')) return forbidden();
    data.name = body.name.trim();
  }
  if (body.slug !== undefined) {
    if (!auth.access.can('org.manage')) return forbidden();
    const check = validateOrgSlug(body.slug);
    if (!check.ok) {
      return NextResponse.json(
        { error: SLUG_ERROR_MESSAGES[check.code], code: 'slug_' + check.code },
        { status: 400 },
      );
    }
    const taken = await prisma.organization.findFirst({
      where: { slug: check.slug, id: { not: orgId } },
      select: { id: true },
    });
    if (taken) {
      return NextResponse.json(
        { error: 'This organization slug is already in use.', code: 'slug_taken' },
        { status: 409 },
      );
    }
    data.slug = check.slug;
  }

  try {
    const org = await prisma.organization.update({
      where: { id: orgId },
      data,
    });

    return NextResponse.json({
      ...org,
      apiKey: org.apiKeyPreview,
      publicApiKey: org.publicApiKey ? org.publicApiKeyPreview : null,
    });
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: unknown }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'This organization slug is already in use.', code: 'slug_taken' },
        { status: 409 },
      );
    }
    throw err;
  }
}

export async function POST(req: Request) {
  const auth = await requireSessionAccess('project.manage');
  if ('error' in auth) return auth.error;
  const orgId = auth.organizationId;

  const body = await req.json();
  const name = (body.name as string)?.trim();
  const description = (body.description as string)?.trim() || null;
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  const baseLanguage = typeof body.baseLanguage === 'string' ? body.baseLanguage.trim() : 'en';
  const languages = Array.isArray(body.languages) ? body.languages : [{ code: baseLanguage }];

  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { maxProjects } = getLimits();
  if (!isUnlimited(maxProjects)) {
    const projectCount = await prisma.project.count({ where: { organizationId: orgId } });
    if (projectCount >= maxProjects) {
      return NextResponse.json(
        { error: limitMessage('Project', maxProjects, 'LIMIT_MAX_PROJECTS') },
        { status: 403 },
      );
    }
  }

  const project = await prisma.project.create({
    data: {
      name,
      description,
      organizationId: orgId,
      referenceLng: baseLanguage,
      sourceLanguage: baseLanguage,
      languages: {
        create: languages.map((l: { code: string; name?: string }) => ({
          code: l.code,
          name: l.name || null,
          isSource: l.code === baseLanguage,
        })),
      },
    },
  });

  return NextResponse.json(project);
}
