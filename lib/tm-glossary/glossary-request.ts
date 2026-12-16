import { readUploadBody } from '@/lib/formats/detect';
import { MAX_IMPORT_BYTES } from '@/lib/formats/zip-safe';
import {
  IMPORT_JSON_OVERHEAD,
  decodeUploadText,
  type ConflictChoice,
  type ImportMode,
} from './import-request';
import { detectGlossaryFormat, parseGlossaryFormat, type GlossaryFormat } from './glossary-service';

export type GlossaryPayload = {
  content: string;
  format: GlossaryFormat;
  mode: ImportMode;
  conflict: ConflictChoice;
};

export type GlossaryReadError = { error: string; status: number };

export function isGlossaryError(
  value: GlossaryPayload | GlossaryReadError,
): value is GlossaryReadError {
  return 'status' in value;
}

function pick(value: unknown, allowed: readonly string[], fallback: string): string | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'string' && allowed.includes(value)) return value;
  return null;
}

/**
 * JSON `{ content, format?, mode?, conflict? }` or a raw CSV/TBX file.
 * `format` (csv or tbx) comes from the JSON body or the query; without it the
 * content decides (a document that starts with "<" is TBX). `mode` defaults to
 * preview, `conflict` to skip. The file is capped at 20 MB.
 */
export async function readGlossaryPayload(
  req: Request,
): Promise<GlossaryPayload | GlossaryReadError> {
  const url = new URL(req.url);
  const json = (req.headers.get('content-type') || '').toLowerCase().includes('application/json');
  const bytes = await readUploadBody(req, MAX_IMPORT_BYTES + (json ? IMPORT_JSON_OVERHEAD : 0));
  if (!bytes) return { error: 'File too large (max 20 MB).', status: 413 };
  const decoded = decodeUploadText(bytes);
  if (typeof decoded !== 'string') return decoded;

  let content = decoded;
  let formatRaw: unknown = url.searchParams.get('format');
  let modeRaw: unknown = url.searchParams.get('mode');
  let conflictRaw: unknown = url.searchParams.get('conflict');
  if (json) {
    let body: unknown;
    try {
      body = JSON.parse(decoded);
    } catch {
      return { error: 'Invalid JSON', status: 400 };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { error: 'Invalid JSON', status: 400 };
    }
    const record = body as Record<string, unknown>;
    if (typeof record.content !== 'string') return { error: 'content required', status: 400 };
    if (Buffer.byteLength(record.content) > MAX_IMPORT_BYTES) {
      return { error: 'File too large (max 20 MB).', status: 413 };
    }
    content = record.content;
    if ('format' in record) formatRaw = record.format;
    if ('mode' in record) modeRaw = record.mode;
    if ('conflict' in record) conflictRaw = record.conflict;
  }

  let format: GlossaryFormat;
  if (formatRaw === undefined || formatRaw === null || formatRaw === '') {
    format = detectGlossaryFormat(content);
  } else {
    const parsed = typeof formatRaw === 'string' ? parseGlossaryFormat(formatRaw) : null;
    if (!parsed) return { error: 'format must be csv or tbx', status: 400 };
    format = parsed;
  }
  const mode = pick(modeRaw, ['preview', 'import'], 'preview');
  const conflict = pick(conflictRaw, ['skip', 'overwrite'], 'skip');
  if (!mode) return { error: 'mode must be preview or import', status: 400 };
  if (!conflict) return { error: 'conflict must be skip or overwrite', status: 400 };
  return {
    content,
    format,
    mode: mode as ImportMode,
    conflict: conflict as ConflictChoice,
  };
}

/** Export format from ?format=, default csv. */
export function exportFormat(req: Request): GlossaryFormat | null {
  const raw = new URL(req.url).searchParams.get('format');
  if (!raw) return 'csv';
  return parseGlossaryFormat(raw);
}
