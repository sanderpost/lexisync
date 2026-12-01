import { getLimits, isUnlimited, utf8Bytes, countWords, limitMessage } from '@/lib/limits';
import prisma from '@/lib/prisma';

export type WriteLimitError = { status: number; code: string; message: string };

/**
 * Call before bulk upserts. `newKeyCount` = how many NEW keys this request may create.
 * `values` = translation strings being written (for size checks).
 * `addedSourceWords` = source-language word delta for this request.
 *
 * All limits are operator-configured (see `lib/limits.ts`) and unlimited by default.
 */
export async function checkWriteBudget(opts: {
  orgId: string;
  newKeyCount: number;
  values: string[];
  addedSourceWords?: number;
}): Promise<WriteLimitError | null> {
  const limits = getLimits();

  if (opts.newKeyCount > 0 && !isUnlimited(limits.maxKeys)) {
    const keys = await prisma.key.count({
      where: { namespace: { project: { organizationId: opts.orgId } } },
    });
    if (keys + opts.newKeyCount > limits.maxKeys) {
      return {
        status: 403,
        code: 'key_limit',
        message: limitMessage('Key', limits.maxKeys, 'LIMIT_MAX_KEYS'),
      };
    }
  }

  if (
    !isUnlimited(limits.maxValueBytes) &&
    opts.values.some((v) => utf8Bytes(v) > limits.maxValueBytes)
  ) {
    return {
      status: 413,
      code: 'value_too_large',
      message: limitMessage('Value size', limits.maxValueBytes, 'LIMIT_MAX_VALUE_BYTES'),
    };
  }

  if (!isUnlimited(limits.maxStorageBytes)) {
    const addBytes = opts.values.reduce((s, v) => s + utf8Bytes(v), 0);
    if (addBytes > limits.maxStorageBytes) {
      return {
        status: 403,
        code: 'storage_limit',
        message: limitMessage('Storage', limits.maxStorageBytes, 'LIMIT_MAX_STORAGE_BYTES'),
      };
    }
  }

  if (
    opts.addedSourceWords &&
    !isUnlimited(limits.maxSourceWords) &&
    opts.addedSourceWords > limits.maxSourceWords
  ) {
    return {
      status: 403,
      code: 'source_words_limit',
      message: limitMessage('Source word', limits.maxSourceWords, 'LIMIT_MAX_SOURCE_WORDS'),
    };
  }

  return null;
}

export async function checkLanguageBudget(projectId: string): Promise<WriteLimitError | null> {
  const { maxLanguages } = getLimits();
  if (isUnlimited(maxLanguages)) return null;
  const count = await prisma.projectLanguage.count({ where: { projectId } });
  if (count >= maxLanguages) {
    return {
      status: 403,
      code: 'language_limit',
      message: limitMessage('Language', maxLanguages, 'LIMIT_MAX_LANGUAGES'),
    };
  }
  return null;
}

export async function checkNamespaceBudget(projectId: string): Promise<WriteLimitError | null> {
  const { maxNamespaces } = getLimits();
  if (isUnlimited(maxNamespaces)) return null;
  const count = await prisma.namespace.count({ where: { projectId } });
  if (count >= maxNamespaces) {
    return {
      status: 403,
      code: 'namespace_limit',
      message: limitMessage('Namespace', maxNamespaces, 'LIMIT_MAX_NAMESPACES'),
    };
  }
  return null;
}

export { countWords };
