/**
 * ED-21: "Key toevoegen" in Editor v2 — form validation into the
 * POST /api/catalog body (key, namespace, description, maxLength) plus the
 * optional source value, which is saved through the normal write path so it
 * gets a revision like any other edit.
 */
import { DESCRIPTION_MAX, MAX_LENGTH_LIMIT } from '../key-metadata';

export type AddKeyForm = {
  identifier: string;
  namespace: string;
  description: string;
  maxLength: string;
  source: string;
};

export type AddKeyField = 'identifier' | 'namespace' | 'description' | 'maxLength';

export type AddKeyRequest = {
  identifier: string;
  namespace: string;
  description?: string;
  maxLength?: number;
};

export type AddKeyCheck =
  | { ok: true; body: AddKeyRequest; source: string }
  | { ok: false; field: AddKeyField; error: AddKeyError };

export type AddKeyError =
  | 'identifierRequired'
  | 'identifierSpaces'
  | 'namespaceInvalid'
  | 'descriptionTooLong'
  | 'maxLengthInvalid';

export function emptyAddKeyForm(namespace: string): AddKeyForm {
  return { identifier: '', namespace, description: '', maxLength: '', source: '' };
}

export function validateAddKey(form: AddKeyForm): AddKeyCheck {
  const identifier = form.identifier.trim();
  if (!identifier) return { ok: false, field: 'identifier', error: 'identifierRequired' };
  if (/\s/.test(identifier)) return { ok: false, field: 'identifier', error: 'identifierSpaces' };
  const namespace = form.namespace.trim() || 'common';
  if (/[\s/]/.test(namespace)) return { ok: false, field: 'namespace', error: 'namespaceInvalid' };
  const description = form.description.trim();
  if (description.length > DESCRIPTION_MAX)
    return { ok: false, field: 'description', error: 'descriptionTooLong' };
  const rawMax = form.maxLength.trim();
  let maxLength: number | undefined;
  if (rawMax) {
    maxLength = Number(rawMax);
    if (!/^\d+$/.test(rawMax) || maxLength < 1 || maxLength > MAX_LENGTH_LIMIT)
      return { ok: false, field: 'maxLength', error: 'maxLengthInvalid' };
  }
  return {
    ok: true,
    body: {
      identifier,
      namespace,
      ...(description ? { description } : {}),
      ...(maxLength !== undefined ? { maxLength } : {}),
    },
    source: form.source,
  };
}

/**
 * Which row to focus after creating a key: the first visible target when a
 * source value was given (ready to translate), otherwise the source row (or
 * the first target when the source row is hidden).
 */
export function focusLangAfterAdd(opts: {
  hasSource: boolean;
  source: string;
  visibleTargets: string[];
  showSource: boolean;
}): string {
  const target = opts.visibleTargets[0];
  if (target && (opts.hasSource || !opts.showSource)) return target;
  return opts.source;
}
