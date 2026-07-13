import prisma from '@/lib/prisma';
import { generateApiKey, slugify } from '@/lib/utils';

export async function getOrganizationByKey(apiKey: string) {
  return prisma.organization.findFirst({
    where: { apiKey },
    include: { projects: true },
  });
}

export async function createOrganization(name: string) {
  const baseSlug = slugify(name) || 'org';
  let slug = baseSlug;
  let n = 0;
  while (await prisma.organization.findUnique({ where: { slug } })) {
    n += 1;
    slug = `${baseSlug}-${n}`;
  }

  const apiKey = generateApiKey('sk');
  const publicApiKey = generateApiKey('pub');

  return prisma.organization.create({
    data: {
      name,
      slug,
      apiKey,
      publicApiKey,
      plan: 'free',
      onboardingStep: 1,
    },
  });
}

export async function requireOrgFromApiKey(req: Request) {
  const apiKey = req.headers.get('x-api-key');
  if (!apiKey) return null;
  return getOrganizationByKey(apiKey);
}