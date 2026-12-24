/**
 * VAR-02: Composable Variants — shared service layer.
 *
 * Variants are named overlay layers on top of a project's Base translations
 * (variantSlug = ""). Hierarchy is strictly capped at 2 levels:
 *   Base -> root parent variant -> child variant.
 *
 * Overrides are sparse (only keys/languages differing from inherited values)
 * and keep an append-only VariantOverrideRevision history.
 */
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';

/** Slugs reserved for CDN/API routing or the implicit Base layer. */
export const RESERVED_VARIANT_SLUGS = [
  'base',
  'immutable',
  'latest',
  'current',
  'preview',
  'variants',
] as const;

export const VARIANT_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const GLOSSARY_TERM_KINDS = ['required', 'preferred', 'forbidden'] as const;
export type GlossaryTermKind = (typeof GLOSSARY_TERM_KINDS)[number];

export const OVERRIDE_CONTENT_STATUSES = ['draft', 'active'] as const;
export type OverrideContentStatus = (typeof OVERRIDE_CONTENT_STATUSES)[number];

export const OVERRIDE_REVIEW_STATUSES = ['unreviewed', 'approved', 'rejected'] as const;
export type OverrideReviewStatus = (typeof OVERRIDE_REVIEW_STATUSES)[number];

export const OVERRIDE_ORIGINS = ['human', 'ai', 'import'] as const;
export type OverrideOrigin = (typeof OVERRIDE_ORIGINS)[number];

/** Typed error so API routes map failures cleanly to HTTP status codes. */
export class VariantError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'VariantError';
  }
}

/** Validate a variant slug: lowercase alphanumeric + hyphens, 1-64 chars, non-reserved. */
export function validateVariantSlug(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new VariantError('validation_error', 'Variant slug is required', 400);
  }
  const slug = raw.trim();
  if (!slug) {
    throw new VariantError('validation_error', 'Variant slug is required', 400);
  }
  if ((RESERVED_VARIANT_SLUGS as readonly string[]).includes(slug.toLowerCase())) {
    throw new VariantError(
      'validation_error',
      `Variant slug "${slug}" is reserved (${RESERVED_VARIANT_SLUGS.join(', ')})`,
      400,
    );
  }
  if (!VARIANT_SLUG_RE.test(slug)) {
    throw new VariantError(
      'validation_error',
      'Variant slug must match ^[a-z0-9][a-z0-9-]{0,63}$ (lowercase letters, digits, hyphens)',
      400,
    );
  }
  return slug;
}

function validateVariantName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new VariantError('validation_error', 'Variant name is required', 400);
  }
  const name = raw.trim();
  if (!name) {
    throw new VariantError('validation_error', 'Variant name is required', 400);
  }
  if (name.length > 200) {
    throw new VariantError('validation_error', 'Variant name must be at most 200 characters', 400);
  }
  return name;
}

function validateLanguageCode(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new VariantError('validation_error', 'languageCode is required', 400);
  }
  return raw.trim();
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

const variantNotFound = (slug: string) =>
  new VariantError('not_found', `Variant "${slug}" not found`, 404);

type Db = typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type VariantSummary = {
  id: string;
  projectId: string;
  slug: string;
  name: string;
  parentId: string | null;
  parentSlug: string | null;
  terminologyInstruction: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  overrideCount: number;
  glossaryTermCount: number;
  childrenCount: number;
};

const variantSummarySelect = {
  id: true,
  projectId: true,
  slug: true,
  name: true,
  parentId: true,
  parent: { select: { slug: true } },
  terminologyInstruction: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      overrides: true,
      glossaryTerms: true,
      children: { where: { archivedAt: null } },
    },
  },
} satisfies Prisma.VariantSelect;

type VariantSummaryRow = Prisma.VariantGetPayload<{ select: typeof variantSummarySelect }>;

function toSummary(row: VariantSummaryRow): VariantSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    slug: row.slug,
    name: row.name,
    parentId: row.parentId,
    parentSlug: row.parent?.slug ?? null,
    terminologyInstruction: row.terminologyInstruction,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    overrideCount: row._count.overrides,
    glossaryTermCount: row._count.glossaryTerms,
    childrenCount: row._count.children,
  };
}

/**
 * Resolve & validate a parent reference (parentId and/or parentSlug) within projectId.
 * Enforces:
 * - parent exists in the same project
 * - parent is not self
 * - parent is not archived
 * - parent is a root variant (parent.parentId === null) -> max 2 levels
 */
async function resolveValidatedParentId(
  db: Db,
  projectId: string,
  ref: { parentId?: string | null; parentSlug?: string | null },
  selfId?: string,
): Promise<string | null> {
  const hasId = ref.parentId !== undefined && ref.parentId !== null && ref.parentId !== '';
  const hasSlug = ref.parentSlug !== undefined && ref.parentSlug !== null && ref.parentSlug !== '';
  if (!hasId && !hasSlug) return null;

  let parent: {
    id: string;
    slug: string;
    parentId: string | null;
    archivedAt: Date | null;
  } | null = null;

  if (hasId) {
    parent = await db.variant.findFirst({
      where: { id: ref.parentId as string, projectId },
      select: { id: true, slug: true, parentId: true, archivedAt: true },
    });
    if (!parent) {
      throw new VariantError('parent_not_found', 'Parent variant not found in this project', 404);
    }
    if (hasSlug && parent.slug !== (ref.parentSlug as string).trim()) {
      throw new VariantError(
        'validation_error',
        'parentId and parentSlug refer to different variants',
        400,
      );
    }
  } else if (hasSlug) {
    const slug = (ref.parentSlug as string).trim();
    parent = await db.variant.findUnique({
      where: { projectId_slug: { projectId, slug } },
      select: { id: true, slug: true, parentId: true, archivedAt: true },
    });
    if (!parent) {
      throw new VariantError(
        'parent_not_found',
        `Parent variant "${slug}" not found in this project`,
        404,
      );
    }
  }

  if (!parent) return null;

  if (selfId && parent.id === selfId) {
    throw new VariantError('invalid_hierarchy', 'A variant cannot be its own parent', 422);
  }
  if (parent.archivedAt !== null) {
    throw new VariantError('parent_archived', `Parent variant "${parent.slug}" is archived`, 422);
  }
  if (parent.parentId !== null) {
    throw new VariantError(
      'max_hierarchy_depth',
      `Parent variant "${parent.slug}" already has a parent (maximum hierarchy depth is 2: Base -> parent -> child)`,
      422,
    );
  }

  return parent.id;
}

async function assertNoActiveChildren(db: Db, variantId: string, slug: string): Promise<void> {
  const activeChildren = await db.variant.count({
    where: { parentId: variantId, archivedAt: null },
  });
  if (activeChildren > 0) {
    throw new VariantError(
      'variant_has_active_children',
      `Variant "${slug}" has ${activeChildren} active child variant(s); archive or detach them first`,
      409,
    );
  }
}

export async function listVariants(
  projectId: string,
  options?: { includeArchived?: boolean },
): Promise<VariantSummary[]> {
  const rows = await prisma.variant.findMany({
    where: {
      projectId,
      ...(options?.includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ createdAt: 'asc' }, { slug: 'asc' }],
    select: variantSummarySelect,
  });
  return rows.map(toSummary);
}

export async function getVariant(projectId: string, slug: string): Promise<VariantSummary> {
  const row = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: variantSummarySelect,
  });
  if (!row) throw variantNotFound(slug);
  return toSummary(row);
}

export type CreateVariantInput = {
  slug: string;
  name: string;
  parentId?: string | null;
  parentSlug?: string | null;
  terminologyInstruction?: string | null;
};

export async function createVariant(
  projectId: string,
  input: CreateVariantInput,
): Promise<VariantSummary> {
  const slug = validateVariantSlug(input.slug);
  const name = validateVariantName(input.name);
  const terminologyInstruction =
    input.terminologyInstruction === undefined || input.terminologyInstruction === null
      ? null
      : String(input.terminologyInstruction);

  const parentId = await resolveValidatedParentId(prisma, projectId, {
    parentId: input.parentId,
    parentSlug: input.parentSlug,
  });

  try {
    const created = await prisma.variant.create({
      data: {
        projectId,
        slug,
        name,
        parentId,
        terminologyInstruction,
      },
      select: variantSummarySelect,
    });
    return toSummary(created);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new VariantError(
        'slug_exists',
        `Variant with slug "${slug}" already exists in this project`,
        409,
      );
    }
    throw err;
  }
}

export type UpdateVariantInput = {
  name?: string;
  parentId?: string | null;
  parentSlug?: string | null;
  terminologyInstruction?: string | null;
  archivedAt?: Date | string | null;
};

export async function updateVariant(
  projectId: string,
  slug: string,
  input: UpdateVariantInput,
): Promise<VariantSummary> {
  const existing = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, slug: true, parentId: true, archivedAt: true },
  });
  if (!existing) throw variantNotFound(slug);

  const data: Prisma.VariantUncheckedUpdateInput = {};

  if (input.name !== undefined) {
    data.name = validateVariantName(input.name);
  }

  if (input.terminologyInstruction !== undefined) {
    data.terminologyInstruction =
      input.terminologyInstruction === null ? null : String(input.terminologyInstruction);
  }

  const parentTouched = input.parentId !== undefined || input.parentSlug !== undefined;
  let nextParentId = existing.parentId;
  if (parentTouched) {
    const detaching =
      (input.parentId === null && (input.parentSlug === undefined || input.parentSlug === null)) ||
      (input.parentSlug === null && (input.parentId === undefined || input.parentId === null));

    if (detaching) {
      nextParentId = null;
      data.parentId = null;
    } else {
      const activeChildren = await prisma.variant.count({
        where: { parentId: existing.id, archivedAt: null },
      });
      if (activeChildren > 0) {
        throw new VariantError(
          'max_hierarchy_depth',
          `Variant "${existing.slug}" has active child variant(s) and cannot be assigned a parent (maximum hierarchy depth is 2)`,
          422,
        );
      }
      nextParentId = await resolveValidatedParentId(
        prisma,
        projectId,
        { parentId: input.parentId, parentSlug: input.parentSlug },
        existing.id,
      );
      data.parentId = nextParentId;
    }
  }

  if (input.archivedAt !== undefined) {
    if (input.archivedAt === null) {
      // Unarchiving: ensure parent (if any) is active.
      if (nextParentId) {
        const parent = await prisma.variant.findUnique({
          where: { id: nextParentId },
          select: { slug: true, archivedAt: true },
        });
        if (parent && parent.archivedAt !== null) {
          throw new VariantError(
            'parent_archived',
            `Cannot unarchive "${existing.slug}" while parent "${parent.slug}" is archived`,
            422,
          );
        }
      }
      data.archivedAt = null;
    } else {
      const parsed =
        input.archivedAt instanceof Date ? input.archivedAt : new Date(String(input.archivedAt));
      if (Number.isNaN(parsed.getTime())) {
        throw new VariantError(
          'validation_error',
          'archivedAt must be a valid ISO date or null',
          400,
        );
      }
      await assertNoActiveChildren(prisma, existing.id, existing.slug);
      data.archivedAt = parsed;
    }
  }

  const updated = await prisma.variant.update({
    where: { id: existing.id },
    data,
    select: variantSummarySelect,
  });
  return toSummary(updated);
}

export async function archiveVariant(projectId: string, slug: string): Promise<VariantSummary> {
  const existing = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, slug: true, archivedAt: true },
  });
  if (!existing) throw variantNotFound(slug);

  await assertNoActiveChildren(prisma, existing.id, existing.slug);

  const updated = await prisma.variant.update({
    where: { id: existing.id },
    data: { archivedAt: existing.archivedAt ?? new Date() },
    select: variantSummarySelect,
  });
  return toSummary(updated);
}

export async function deleteVariant(
  projectId: string,
  slug: string,
): Promise<{ deleted: true; id: string; slug: string }> {
  const existing = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, slug: true },
  });
  if (!existing) throw variantNotFound(slug);

  await assertNoActiveChildren(prisma, existing.id, existing.slug);

  await prisma.variant.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id, slug: existing.slug };
}

// ---------------------------------------------------------------------------
// VariantGlossaryTerm CRUD
// ---------------------------------------------------------------------------

export type VariantGlossaryTermInput = {
  sourceTerm: string;
  languageCode?: string | null;
  targetTerm?: string | null;
  kind: GlossaryTermKind;
  caseSensitive?: boolean;
  notes?: string | null;
  enabled?: boolean;
};

export async function listVariantGlossaryTerms(projectId: string, slug: string) {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true },
  });
  if (!variant) throw variantNotFound(slug);

  return prisma.variantGlossaryTerm.findMany({
    where: { variantId: variant.id },
    orderBy: [{ sourceTerm: 'asc' }, { languageCode: 'asc' }],
  });
}

export async function upsertVariantGlossaryTerm(
  projectId: string,
  slug: string,
  input: VariantGlossaryTermInput,
) {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, slug: true, archivedAt: true },
  });
  if (!variant) throw variantNotFound(slug);
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${slug}" is archived`, 409);
  }

  if (typeof input.sourceTerm !== 'string' || !input.sourceTerm.trim()) {
    throw new VariantError('validation_error', 'sourceTerm is required', 400);
  }
  const sourceTerm = input.sourceTerm.trim();

  if (!(GLOSSARY_TERM_KINDS as readonly string[]).includes(input.kind)) {
    throw new VariantError(
      'validation_error',
      `kind must be one of: ${GLOSSARY_TERM_KINDS.join(', ')}`,
      400,
    );
  }

  const languageCode =
    input.languageCode === undefined || input.languageCode === null || !input.languageCode.trim()
      ? null
      : input.languageCode.trim();

  let targetTerm: string | null = null;
  if (input.kind === 'forbidden') {
    targetTerm = null;
  } else {
    if (typeof input.targetTerm !== 'string' || !input.targetTerm.trim()) {
      throw new VariantError(
        'validation_error',
        `targetTerm is required for kind "${input.kind}"`,
        400,
      );
    }
    targetTerm = input.targetTerm.trim();
  }

  const caseSensitive = input.caseSensitive ?? false;
  const enabled = input.enabled ?? true;
  const notes = input.notes === undefined || input.notes === null ? null : String(input.notes);

  // Use findFirst + update/create because PostgreSQL treats NULL != NULL in compound uniques.
  const existing = await prisma.variantGlossaryTerm.findFirst({
    where: {
      variantId: variant.id,
      sourceTerm,
      languageCode,
    },
    select: { id: true },
  });

  if (existing) {
    const term = await prisma.variantGlossaryTerm.update({
      where: { id: existing.id },
      data: { targetTerm, kind: input.kind, caseSensitive, notes, enabled },
    });
    return { term, created: false };
  }

  const term = await prisma.variantGlossaryTerm.create({
    data: {
      variantId: variant.id,
      sourceTerm,
      languageCode,
      targetTerm,
      kind: input.kind,
      caseSensitive,
      notes,
      enabled,
    },
  });
  return { term, created: true };
}

export async function deleteVariantGlossaryTerm(
  projectId: string,
  slug: string,
  termId: string,
): Promise<{ deleted: true; id: string }> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, archivedAt: true },
  });
  if (!variant) throw variantNotFound(slug);
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${slug}" is archived`, 409);
  }

  const term = await prisma.variantGlossaryTerm.findFirst({
    where: { id: termId, variantId: variant.id },
    select: { id: true },
  });
  if (!term) {
    throw new VariantError(
      'not_found',
      `Glossary term "${termId}" not found on variant "${slug}"`,
      404,
    );
  }

  await prisma.variantGlossaryTerm.delete({ where: { id: term.id } });
  return { deleted: true, id: term.id };
}

// ---------------------------------------------------------------------------
// Sparse VariantOverride + append-only VariantOverrideRevision
// ---------------------------------------------------------------------------

async function resolveProjectKey(
  projectId: string,
  ref: { keyId?: string; namespace?: string; identifier?: string },
): Promise<{ id: string; identifier: string; namespaceName: string }> {
  if (ref.keyId) {
    const k = await prisma.key.findFirst({
      where: { id: ref.keyId, namespace: { projectId } },
      select: { id: true, identifier: true, namespace: { select: { name: true } } },
    });
    if (!k) {
      throw new VariantError('key_not_found', `Key "${ref.keyId}" not found in this project`, 404);
    }
    return { id: k.id, identifier: k.identifier, namespaceName: k.namespace.name };
  }
  if (ref.namespace && ref.identifier) {
    const k = await prisma.key.findFirst({
      where: {
        identifier: ref.identifier,
        namespace: { projectId, name: ref.namespace },
      },
      select: { id: true, identifier: true, namespace: { select: { name: true } } },
    });
    if (!k) {
      throw new VariantError(
        'key_not_found',
        `Key "${ref.namespace}:${ref.identifier}" not found in this project`,
        404,
      );
    }
    return { id: k.id, identifier: k.identifier, namespaceName: k.namespace.name };
  }
  throw new VariantError('validation_error', 'keyId (or namespace + identifier) is required', 400);
}

export type ListVariantOverridesOptions = {
  languageCode?: string;
  namespace?: string;
  staleOnly?: boolean;
  search?: string;
};

export async function listVariantOverrides(
  projectId: string,
  slug: string,
  options?: ListVariantOverridesOptions,
) {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true },
  });
  if (!variant) throw variantNotFound(slug);

  const search = options?.search?.trim();
  const rows = await prisma.variantOverride.findMany({
    where: {
      variantId: variant.id,
      ...(options?.languageCode ? { languageCode: options.languageCode } : {}),
      ...(options?.staleOnly ? { stale: true } : {}),
      ...(options?.namespace ? { key: { namespace: { name: options.namespace } } } : {}),
      ...(search
        ? {
            OR: [
              { value: { contains: search, mode: 'insensitive' } },
              { key: { identifier: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
    include: {
      key: {
        select: {
          identifier: true,
          namespace: { select: { name: true } },
        },
      },
    },
    orderBy: [{ languageCode: 'asc' }, { updatedAt: 'desc' }],
  });

  return rows.map((r) => ({
    id: r.id,
    variantId: r.variantId,
    keyId: r.keyId,
    key: r.key.identifier,
    namespace: r.key.namespace.name,
    languageCode: r.languageCode,
    value: r.value,
    contentStatus: r.contentStatus,
    reviewStatus: r.reviewStatus,
    origin: r.origin,
    stale: r.stale,
    basedOnBaseRevisionId: r.basedOnBaseRevisionId,
    currentRevisionId: r.currentRevisionId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
}

export type UpsertVariantOverrideInput = {
  keyId?: string;
  namespace?: string;
  identifier?: string;
  languageCode: string;
  value: string;
  contentStatus?: OverrideContentStatus;
  reviewStatus?: OverrideReviewStatus;
  origin?: OverrideOrigin;
  actorUserId?: string | null;
  actorEmail?: string | null;
};

export async function upsertVariantOverride(
  projectId: string,
  slug: string,
  input: UpsertVariantOverrideInput,
) {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, slug: true, archivedAt: true },
  });
  if (!variant) throw variantNotFound(slug);
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${slug}" is archived`, 409);
  }

  const key = await resolveProjectKey(projectId, {
    keyId: input.keyId,
    namespace: input.namespace,
    identifier: input.identifier,
  });

  const languageCode = validateLanguageCode(input.languageCode);

  if (typeof input.value !== 'string') {
    throw new VariantError('validation_error', 'value must be a string', 400);
  }

  const contentStatus: OverrideContentStatus = input.contentStatus ?? 'active';
  if (!(OVERRIDE_CONTENT_STATUSES as readonly string[]).includes(contentStatus)) {
    throw new VariantError(
      'validation_error',
      `contentStatus must be one of: ${OVERRIDE_CONTENT_STATUSES.join(', ')}`,
      400,
    );
  }

  const reviewStatus: OverrideReviewStatus = input.reviewStatus ?? 'unreviewed';
  if (!(OVERRIDE_REVIEW_STATUSES as readonly string[]).includes(reviewStatus)) {
    throw new VariantError(
      'validation_error',
      `reviewStatus must be one of: ${OVERRIDE_REVIEW_STATUSES.join(', ')}`,
      400,
    );
  }

  const origin: OverrideOrigin = input.origin ?? 'human';
  if (!(OVERRIDE_ORIGINS as readonly string[]).includes(origin)) {
    throw new VariantError(
      'validation_error',
      `origin must be one of: ${OVERRIDE_ORIGINS.join(', ')}`,
      400,
    );
  }

  const baseTranslation = await prisma.translation.findUnique({
    where: { keyId_languageCode: { keyId: key.id, languageCode } },
    select: { currentRevisionId: true },
  });
  const basedOnBaseRevisionId = baseTranslation?.currentRevisionId ?? null;

  // Explicit human (or fresh) edits clear stale.
  const stale = false;

  const { override, revision } = await prisma.$transaction(async (tx) => {
    const upserted = await tx.variantOverride.upsert({
      where: {
        variantId_keyId_languageCode: {
          variantId: variant.id,
          keyId: key.id,
          languageCode,
        },
      },
      create: {
        variantId: variant.id,
        keyId: key.id,
        languageCode,
        value: input.value,
        contentStatus,
        reviewStatus,
        origin,
        stale,
        basedOnBaseRevisionId,
      },
      update: {
        value: input.value,
        contentStatus,
        reviewStatus,
        origin,
        stale,
        basedOnBaseRevisionId,
      },
    });

    const rev = await tx.variantOverrideRevision.create({
      data: {
        overrideId: upserted.id,
        value: input.value,
        contentStatus,
        reviewStatus,
        origin,
        actorUserId: input.actorUserId ?? null,
        actorEmail: input.actorEmail ?? null,
        basedOnBaseRevisionId,
      },
    });

    const finalOverride = await tx.variantOverride.update({
      where: { id: upserted.id },
      data: { currentRevisionId: rev.id },
    });

    return { override: finalOverride, revision: rev };
  });

  return {
    override: {
      ...override,
      key: key.identifier,
      namespace: key.namespaceName,
    },
    revision,
  };
}

export async function deleteVariantOverride(
  projectId: string,
  slug: string,
  input: { keyId?: string; namespace?: string; identifier?: string; languageCode: string },
): Promise<{ deleted: true; keyId: string; languageCode: string }> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: { id: true, archivedAt: true },
  });
  if (!variant) throw variantNotFound(slug);
  if (variant.archivedAt !== null) {
    throw new VariantError('variant_archived', `Variant "${slug}" is archived`, 409);
  }

  const key = await resolveProjectKey(projectId, {
    keyId: input.keyId,
    namespace: input.namespace,
    identifier: input.identifier,
  });
  const languageCode = validateLanguageCode(input.languageCode);

  const existing = await prisma.variantOverride.findUnique({
    where: {
      variantId_keyId_languageCode: {
        variantId: variant.id,
        keyId: key.id,
        languageCode,
      },
    },
    select: { id: true },
  });
  if (!existing) {
    throw new VariantError(
      'not_found',
      `Override not found for key "${key.id}" and language "${languageCode}" on variant "${slug}"`,
      404,
    );
  }

  await prisma.variantOverride.delete({ where: { id: existing.id } });
  return { deleted: true, keyId: key.id, languageCode };
}

// ---------------------------------------------------------------------------
// Resolution helper: child -> parent -> Base
// ---------------------------------------------------------------------------

export type ResolvedSource = 'variant' | 'parent' | 'base';

export type ResolvedVariantOverrideMeta = {
  id: string;
  variantId: string;
  variantSlug: string;
  contentStatus: string;
  reviewStatus: string;
  origin: string;
  stale: boolean;
  basedOnBaseRevisionId: string | null;
  currentRevisionId: string | null;
  updatedAt: Date;
};

export type ResolvedVariantTranslation = {
  keyId: string;
  key: string;
  namespace: string;
  languageCode: string;
  value: string;
  source: ResolvedSource;
  stale: boolean;
  override?: ResolvedVariantOverrideMeta;
  /** UI-10: value this row would inherit (parent active override, else Base) when source is 'variant'. */
  inheritedValue?: string | null;
  /** UI-10: where `inheritedValue` comes from. */
  inheritedSource?: 'parent' | 'base' | null;
};

export type ResolveVariantTranslationsOptions = {
  languageCode?: string;
  namespace?: string;
  keyIds?: string[];
  includeDrafts?: boolean;
  /** UI-10: also report the inherited (parent/Base) value behind each own override. */
  includeInherited?: boolean;
};

/**
 * Resolve effective translations for a variant across (keyId, languageCode).
 * Precedence: child active override -> parent active override -> Base active translation.
 * When includeDrafts is true, draft overrides and draft Base translations are also eligible;
 * when false (default), a draft override is skipped and falls back cleanly to parent/Base.
 *
 * Designed to be reused directly by VAR-03 (publishWithManifest) and VAR-07 (editor UI).
 */
export async function resolveVariantTranslations(
  projectId: string,
  slug: string,
  options?: ResolveVariantTranslationsOptions,
): Promise<ResolvedVariantTranslation[]> {
  const variant = await prisma.variant.findUnique({
    where: { projectId_slug: { projectId, slug } },
    select: {
      id: true,
      slug: true,
      parentId: true,
      parent: {
        select: {
          id: true,
          slug: true,
          archivedAt: true,
        },
      },
    },
  });
  if (!variant) throw variantNotFound(slug);

  const includeDrafts = options?.includeDrafts ?? false;
  const activeParent = variant.parent && variant.parent.archivedAt === null ? variant.parent : null;

  if (options?.keyIds && options.keyIds.length === 0) {
    return [];
  }

  const keys = await prisma.key.findMany({
    where: {
      namespace: {
        projectId,
        ...(options?.namespace ? { name: options.namespace } : {}),
      },
      ...(options?.keyIds ? { id: { in: options.keyIds } } : {}),
    },
    select: {
      id: true,
      identifier: true,
      namespace: { select: { name: true } },
    },
  });

  if (keys.length === 0) return [];

  const keyMap = new Map(
    keys.map((k) => [k.id, { identifier: k.identifier, namespace: k.namespace.name }]),
  );
  const keyIdList = keys.map((k) => k.id);
  const langFilter = options?.languageCode ? { languageCode: options.languageCode } : {};

  const [baseRows, childRows, parentRows] = await Promise.all([
    prisma.translation.findMany({
      where: {
        keyId: { in: keyIdList },
        ...langFilter,
      },
      select: {
        keyId: true,
        languageCode: true,
        value: true,
        contentStatus: true,
        stale: true,
      },
    }),
    prisma.variantOverride.findMany({
      where: {
        variantId: variant.id,
        keyId: { in: keyIdList },
        ...langFilter,
      },
      select: {
        id: true,
        variantId: true,
        keyId: true,
        languageCode: true,
        value: true,
        contentStatus: true,
        reviewStatus: true,
        origin: true,
        stale: true,
        basedOnBaseRevisionId: true,
        currentRevisionId: true,
        updatedAt: true,
      },
    }),
    activeParent
      ? prisma.variantOverride.findMany({
          where: {
            variantId: activeParent.id,
            keyId: { in: keyIdList },
            ...langFilter,
          },
          select: {
            id: true,
            variantId: true,
            keyId: true,
            languageCode: true,
            value: true,
            contentStatus: true,
            reviewStatus: true,
            origin: true,
            stale: true,
            basedOnBaseRevisionId: true,
            currentRevisionId: true,
            updatedAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const pairKey = (keyId: string, languageCode: string) => `${keyId}\u0000${languageCode}`;

  const baseMap = new Map(baseRows.map((r) => [pairKey(r.keyId, r.languageCode), r]));
  const childMap = new Map(childRows.map((r) => [pairKey(r.keyId, r.languageCode), r]));
  const parentMap = new Map(parentRows.map((r) => [pairKey(r.keyId, r.languageCode), r]));

  const allPairs = new Set<string>([...baseMap.keys(), ...parentMap.keys(), ...childMap.keys()]);

  const isEligible = (contentStatus: string) => includeDrafts || contentStatus === 'active';

  const inheritedBehind = (
    pk: string,
  ): Pick<ResolvedVariantTranslation, 'inheritedValue' | 'inheritedSource'> => {
    const parent = parentMap.get(pk);
    if (parent && activeParent && isEligible(parent.contentStatus)) {
      return { inheritedValue: parent.value, inheritedSource: 'parent' };
    }
    const base = baseMap.get(pk);
    if (base && isEligible(base.contentStatus)) {
      return { inheritedValue: base.value, inheritedSource: 'base' };
    }
    return { inheritedValue: null, inheritedSource: null };
  };

  const resolved: ResolvedVariantTranslation[] = [];

  for (const pk of allPairs) {
    const sep = pk.indexOf('\u0000');
    const keyId = pk.slice(0, sep);
    const languageCode = pk.slice(sep + 1);
    const meta = keyMap.get(keyId);
    if (!meta) continue;

    const child = childMap.get(pk);
    if (child && isEligible(child.contentStatus)) {
      resolved.push({
        keyId,
        key: meta.identifier,
        namespace: meta.namespace,
        languageCode,
        value: child.value,
        source: 'variant',
        stale: child.stale,
        ...(options?.includeInherited ? inheritedBehind(pk) : {}),
        override: {
          id: child.id,
          variantId: child.variantId,
          variantSlug: variant.slug,
          contentStatus: child.contentStatus,
          reviewStatus: child.reviewStatus,
          origin: child.origin,
          stale: child.stale,
          basedOnBaseRevisionId: child.basedOnBaseRevisionId,
          currentRevisionId: child.currentRevisionId,
          updatedAt: child.updatedAt,
        },
      });
      continue;
    }

    const parent = parentMap.get(pk);
    if (parent && activeParent && isEligible(parent.contentStatus)) {
      resolved.push({
        keyId,
        key: meta.identifier,
        namespace: meta.namespace,
        languageCode,
        value: parent.value,
        source: 'parent',
        stale: parent.stale,
        override: {
          id: parent.id,
          variantId: parent.variantId,
          variantSlug: activeParent.slug,
          contentStatus: parent.contentStatus,
          reviewStatus: parent.reviewStatus,
          origin: parent.origin,
          stale: parent.stale,
          basedOnBaseRevisionId: parent.basedOnBaseRevisionId,
          currentRevisionId: parent.currentRevisionId,
          updatedAt: parent.updatedAt,
        },
      });
      continue;
    }

    const base = baseMap.get(pk);
    if (base && isEligible(base.contentStatus)) {
      resolved.push({
        keyId,
        key: meta.identifier,
        namespace: meta.namespace,
        languageCode,
        value: base.value,
        source: 'base',
        stale: base.stale,
      });
    }
  }

  resolved.sort((a, b) => {
    if (a.namespace !== b.namespace) return a.namespace.localeCompare(b.namespace);
    if (a.key !== b.key) return a.key.localeCompare(b.key);
    return a.languageCode.localeCompare(b.languageCode);
  });

  return resolved;
}
