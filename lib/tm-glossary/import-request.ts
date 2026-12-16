import { readUploadBody } from '@/lib/formats/detect';
import { MAX_IMPORT_BYTES } from '@/lib/formats/zip-safe';

/** Room for a JSON envelope around a file that is itself at the 20 MB cap. */
export const IMPORT_JSON_OVERHEAD = 64 * 1024;

export type ImportMode = 'preview' | 'import';
export type ConflictChoice = 'skip' | 'overwrite';

export type ImportPayload = {
  content: string;
  mode: ImportMode;
  conflict: ConflictChoice;
};

export type ImportReadError = { error: string; status: number };

export function isImportError(value: ImportPayload | ImportReadError): value is ImportReadError {
  return 'status' in value;
}

export function decodeUploadText(bytes: Uint8Array): string | ImportReadError {
  if (
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
  ) {
    return { error: 'The file must be UTF-8.', status: 400 };
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (text.includes('\0')) return { error: 'The file must be UTF-8.', status: 400 };
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function pick(value: unknown, allowed: readonly string[], fallback: string): string | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'string' && allowed.includes(value)) return value;
  return null;
}

/**
 * JSON `{ content, mode, conflict }` or a raw file.
 * `mode` defaults to preview, `conflict` to skip. The file itself is capped at 20 MB.
 */
export async function readImportPayload(req: Request): Promise<ImportPayload | ImportReadError> {
  const url = new URL(req.url);
  const json = (req.headers.get('content-type') || '').toLowerCase().includes('application/json');
  const bytes = await readUploadBody(req, MAX_IMPORT_BYTES + (json ? IMPORT_JSON_OVERHEAD : 0));
  if (!bytes) return { error: 'File too large (max 20 MB).', status: 413 };
  const decoded = decodeUploadText(bytes);
  if (typeof decoded !== 'string') return decoded;

  let content = decoded;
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
    if ('mode' in record) modeRaw = record.mode;
    if ('conflict' in record) conflictRaw = record.conflict;
  }

  const mode = pick(modeRaw, ['preview', 'import'], 'preview');
  const conflict = pick(conflictRaw, ['skip', 'overwrite'], 'skip');
  if (!mode) return { error: 'mode must be preview or import', status: 400 };
  if (!conflict) return { error: 'conflict must be skip or overwrite', status: 400 };
  return { content, mode: mode as ImportMode, conflict: conflict as ConflictChoice };
}
