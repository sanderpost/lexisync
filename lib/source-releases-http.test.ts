import { describe, expect, it } from 'vitest';
import { legacyReleaseErrorResponse, releaseFromRequest } from './source-releases-http';
import { SourceReleaseError } from './source-releases';

describe('SR-03 release request helpers', () => {
  it('reads release from body, then query', () => {
    const req = new Request('http://x/api/sync?release=q1', { method: 'POST' });
    expect(releaseFromRequest(req, { release: 'b1' })).toBe('b1');
    expect(releaseFromRequest(req, {})).toBe('q1');
    expect(releaseFromRequest(req, { release: '' })).toBe('q1');
    expect(releaseFromRequest(new Request('http://x/api/sync'), null)).toBeUndefined();
  });

  it('maps service errors to the legacy shape', async () => {
    const r = legacyReleaseErrorResponse(new SourceReleaseError('not_found', 'nope', 404));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: 'nope', code: 'not_found' });
    expect(() => legacyReleaseErrorResponse(new Error('boom'))).toThrow('boom');
  });
});
