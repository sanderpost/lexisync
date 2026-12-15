import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  apiKeyFrom,
  cookieHeader,
  projectIdFrom,
  rememberKey,
  safeFailure,
  setCookiesOf,
} from './action-e2e-seed.mjs';

describe('action e2e seed', () => {
  const dirs = [];

  afterEach(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  it('keeps the session cookie and reads the key and project id', () => {
    const cookie = cookieHeader('', [
      'lexisync_session=abc; Path=/; HttpOnly; Secure',
      'other=1; Path=/',
    ]);
    expect(cookie).toContain('lexisync_session=abc');
    expect(cookieHeader(cookie, ['other=2; Path=/'])).toBe('lexisync_session=abc; other=2');
    expect(apiKeyFrom({ key: 'sk_abc' })).toBe('sk_abc');
    expect(projectIdFrom({ data: { id: 'proj_1' } })).toBe('proj_1');
    expect(projectIdFrom({ id: 'proj_2' })).toBe('proj_2');
    expect(setCookiesOf({ getSetCookie: () => ['a=b; Path=/'], get: () => '' })).toEqual([
      'a=b; Path=/',
    ]);
    expect(safeFailure(403, { error: 'forbidden', code: 'scopes_forbidden' })).toBe(
      'HTTP 403 (scopes_forbidden: forbidden)',
    );
    expect(safeFailure(500, { error: 'sk_should_not_appear' })).toBe('HTTP 500');
  });

  it('masks the key and records the project id without writing the key to the output', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-seed-'));
    dirs.push(dir);
    const envFile = path.join(dir, 'env');
    const outFile = path.join(dir, 'out');
    fs.writeFileSync(envFile, '');
    fs.writeFileSync(outFile, '');
    const lines = [];
    const write = process.stdout.write;
    process.stdout.write = (chunk) => {
      lines.push(String(chunk));
      return true;
    };
    try {
      rememberKey('sk_0123456789abcdef0123456789abcdef', {
        GITHUB_ACTIONS: 'true',
        GITHUB_ENV: envFile,
        GITHUB_OUTPUT: outFile,
        LEXISYNC_E2E_PROJECT: 'proj_1',
      });
    } finally {
      process.stdout.write = write;
    }
    expect(lines.join('')).toBe('::add-mask::sk_0123456789abcdef0123456789abcdef\n');
    expect(fs.readFileSync(envFile, 'utf8')).toContain('sk_0123456789abcdef0123456789abcdef');
    expect(fs.readFileSync(outFile, 'utf8')).toBe('project-id=proj_1\n');
    expect(fs.readFileSync(outFile, 'utf8')).not.toContain('sk_');
  });
});
