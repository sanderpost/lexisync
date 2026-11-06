import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { PLANS } from '@/lib/plans';
import type { PlanId } from '@/lib/plans';
import { isPricingEnabled } from '@/lib/features';

async function getOrgId() {
  const session = await getSession();
  return session.organizationId;
}

export async function GET() {
  const orgId = await getOrgId();
  if (!orgId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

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
    apiKey: org.apiKey ? `…${org.apiKey.slice(-8)}` : null,
    stats: { keyCount },
  });
}

export async function PATCH(req: Request) {
  const orgId = await getOrgId();
  if (!orgId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.onboardingStep === 'number') data.onboardingStep = body.onboardingStep;
  if (typeof body.onboardingComplete === 'boolean')
    data.onboardingComplete = body.onboardingComplete;
  if (typeof body.name === 'string') data.name = body.name.trim();

  data.plan = 'pro';

  const org = await prisma.organization.update({
    where: { id: orgId },
    data,
  });

  return NextResponse.json(org);
}

export async function POST(req: Request) {
  const orgId = await getOrgId();
  if (!orgId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const name = (body.name as string)?.trim();
  const description = (body.description as string)?.trim() || null;
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  const baseLanguage = typeof body.baseLanguage === 'string' ? body.baseLanguage.trim() : 'en';
  const languages = Array.isArray(body.languages) ? body.languages : [{ code: baseLanguage }];

  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const projectCount = await prisma.project.count({ where: { organizationId: orgId } });
  if (projectCount >= PLANS.pro.maxProjects) {
    return NextResponse.json({ error: 'Project limit reached for your plan' }, { status: 403 });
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
