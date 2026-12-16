import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { detectUpload, readUploadBody, uploadPath, MAX_IMPORT_ROWS } from '@/lib/formats/detect';
import { MAX_IMPORT_BYTES } from '@/lib/formats/zip-safe';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * P2-04: upload a translation file and detect its format, language and namespace.
 * Writes nothing. The body is refused above 20 MB before it is parsed.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const type = req.headers.get('content-type') || '';
  const multipart = type.includes('multipart/form-data');
  const body = await readUploadBody(req, MAX_IMPORT_BYTES + (multipart ? MULTIPART_OVERHEAD : 0));
  if (!body) return NextResponse.json({ error: 'File too large (max 20 MB).' }, { status: 413 });

  let filename = 'upload';
  let bytes = body;
  if (multipart) {
    const form = await new Request(req.url, {
      method: 'POST',
      headers: { 'content-type': type },
      body: Buffer.from(body),
    })
      .formData()
      .catch(() => null);
    const file = form?.get('file');
    if (!form || !file || typeof file === 'string') {
      return NextResponse.json({ error: 'file required' }, { status: 400 });
    }
    const rawPath = form.get('path');
    const hinted = typeof rawPath === 'string' && rawPath.trim() ? uploadPath(rawPath) : null;
    if (typeof rawPath === 'string' && rawPath.trim() && !hinted) {
      return NextResponse.json({ error: 'The file path is not valid.' }, { status: 400 });
    }
    const fromName = uploadPath(file.name || '') ?? (file.name ? null : 'upload');
    if (!hinted && fromName === null) {
      return NextResponse.json({ error: 'The file path is not valid.' }, { status: 400 });
    }
    filename = hinted || fromName || 'upload';
    bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > MAX_IMPORT_BYTES) {
      return NextResponse.json({ error: 'File too large (max 20 MB).' }, { status: 413 });
    }
  } else {
    const raw = new URL(req.url).searchParams.get('filename');
    if (raw && raw.trim()) {
      const hinted = uploadPath(raw);
      if (!hinted) {
        return NextResponse.json({ error: 'The file path is not valid.' }, { status: 400 });
      }
      filename = hinted;
    }
  }

  const detected = detectUpload(filename, bytes);
  if (!detected.ok) {
    return NextResponse.json({ error: detected.error }, { status: detected.status });
  }
  return NextResponse.json({
    format: detected.upload.format,
    language: detected.upload.language,
    namespace: detected.upload.namespace,
    files: detected.upload.files,
    limits: { maxBytes: MAX_IMPORT_BYTES, maxRows: MAX_IMPORT_ROWS },
  });
}
