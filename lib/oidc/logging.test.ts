import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => path.join(dir, name));
}

describe('OIDC logging (P2-09)', () => {
  it('does not log tokens, the verifier or the client secret', () => {
    const files = [
      ...sourceFiles(path.join(root, 'lib/oidc')),
      path.join(root, 'app/api/auth/oidc/route.ts'),
      path.join(root, 'app/api/auth/callback/oidc/route.ts'),
    ];
    const banned =
      /idToken|id_token|access_token|refresh_token|codeVerifier|code_verifier|clientSecret|client_secret|OIDC_CLIENT_SECRET/;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const calls = src.match(/console\.\w+\([^;]*\)/g) ?? [];
      for (const call of calls) {
        expect(call, file).not.toMatch(banned);
      }
    }
    const config = readFileSync(path.join(root, 'lib/oidc/config.ts'), 'utf8');
    expect(config).toContain('OIDC_CLIENT_SECRET');
    expect(config).not.toMatch(/console\./);
  });
});
