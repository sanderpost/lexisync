import { describe, expect, it } from 'vitest';
import { decodeUploadText, isImportError, readImportPayload } from './import-request';

const json = (body: unknown, headers?: Record<string, string>) =>
  new Request('http://x/tmx?mode=preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('readImportPayload', () => {
  it('reads JSON and defaults to preview and skip', async () => {
    const payload = await readImportPayload(json({ content: '<tmx/>' }));
    expect(payload).toEqual({ content: '<tmx/>', mode: 'preview', conflict: 'skip' });
  });

  it('reads a raw TMX body and the query', async () => {
    const payload = await readImportPayload(
      new Request('http://x/tmx?mode=import&conflict=overwrite', {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: '<tmx/>',
      }),
    );
    expect(payload).toEqual({ content: '<tmx/>', mode: 'import', conflict: 'overwrite' });
  });

  it('refuses a bad mode, bad JSON and a missing content field', async () => {
    for (const result of [
      await readImportPayload(json({ content: 'x', mode: 'merge' })),
      await readImportPayload(json('{')),
      await readImportPayload(json({ mode: 'preview' })),
    ]) {
      expect(isImportError(result) && result.status).toBe(400);
    }
  });

  it('refuses UTF-16 and a declared body over 20 MB', async () => {
    expect(decodeUploadText(Uint8Array.of(0xff, 0xfe, 0x41, 0x00))).toMatchObject({ status: 400 });
    const huge = await readImportPayload(
      new Request('http://x/tmx', {
        method: 'POST',
        headers: { 'content-type': 'text/xml', 'content-length': String(21 * 1024 * 1024) },
        body: '<tmx/>',
      }),
    );
    expect(huge).toMatchObject({ status: 413 });
  });
});
