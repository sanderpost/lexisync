import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  listProjectLanguages,
} from '@/lib/api';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;

  const projects = await prisma.project.findMany({
    where: { organizationId: auth.org.id },
    orderBy: { createdAt: 'desc' },
  });

  const out = await Promise.all(
    projects.map(async (p) => {
      const languages = await listProjectLanguages(p.id);
      const nsCount = await prisma.namespace.count({ where: { projectId: p.id } });
      const keyCount = await prisma.key.count({ where: { namespace: { projectId: p.id } } });
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        referenceLng: p.referenceLng,
        sourceLanguage: p.sourceLanguage,
        languages,
        stats: { namespaces: nsCount, keys: keyCount },
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    }),
  );

  return apiOk({ projects: out });
}

export async function POST(req: Request) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;

  let body: {
    name?: string;
    description?: string;
    referenceLng?: string;
    /** Source language — where saveMissing lands. Defaults to referenceLng. */
    sourceLanguage?: string;
    languages?: string[];
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  if (!body.name?.trim()) {
    return apiError('validation_error', 'name is required');
  }

  const isRealLang = (c: unknown): c is string =>
    typeof c === 'string' && /^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(c.trim());

  const referenceLng = (isRealLang(body.referenceLng) ? body.referenceLng : 'en').toLowerCase();
  // Default sourceLanguage = referenceLng (existing projects keep their working language).
  // API consumer can override to match the language their code's defaultValues are in.
  const sourceLanguage = (isRealLang(body.sourceLanguage) ? body.sourceLanguage : referenceLng).toLowerCase();
  const project = await prisma.project.create({
    data: {
      name: body.name.trim(),
      description: body.description?.trim() || null,
      organizationId: auth.org.id,
      referenceLng,
      sourceLanguage,
      languages: {
        create: [
          { code: sourceLanguage, name: sourceLanguage, isSource: true },
          ...((body.languages || [])
            .map((c) => c.toLowerCase())
            .filter((c) => c && c !== sourceLanguage)
            .map((code) => ({ code, name: code, isSource: false })) as {
            code: string;
            name: string;
            isSource: boolean;
          }[]),
        ],
      },
      namespaces: {
        create: { name: 'common' },
      },
    },
    include: { languages: true, namespaces: true },
  });

  return apiOk(
    {
      id: project.id,
      name: project.name,
      description: project.description,
      referenceLng: project.referenceLng,
      sourceLanguage: project.sourceLanguage,
      languages: project.languages.map((l) => l.code),
      namespaces: project.namespaces.map((n) => n.name),
      createdAt: project.createdAt.toISOString(),
    },
    { status: 201 },
  );
}
