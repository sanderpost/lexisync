import { readUploadBody } from '@/lib/formats/detect';
import { MAX_IMPORT_BYTES } from '@/lib/formats/zip-safe';

/** Read a JSON body, refusing anything over 20 MB. */
export async function readImportJson(
  req: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const bytes = await readUploadBody(req, MAX_IMPORT_BYTES);
  if (!bytes) return { ok: false, status: 413, error: 'File too large (max 20 MB).' };
  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' };
  }
}
