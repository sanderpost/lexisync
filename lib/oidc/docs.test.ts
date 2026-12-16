import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '@/lib/auth-i18n/en';
import { nl } from '@/lib/auth-i18n/nl';

const root = path.resolve(__dirname, '../..');

function read(rel: string) {
  return readFileSync(path.join(root, rel), 'utf8');
}

describe('OIDC self-hosting docs (P2-09)', () => {
  it('documents discovery, the domain map, the break-glass and the additive migration', () => {
    const notes = read('docs/release-2.0-notes.md');
    const docker = read('docker/README.md');
    for (const doc of [notes, docker]) {
      expect(doc).toContain('OIDC_ISSUER');
      expect(doc).toContain('OIDC_CLIENT_SECRET');
      expect(doc).toContain('OIDC_DOMAIN_MAP');
      expect(doc).toContain('PASSWORD_LOGIN_DISABLED');
      expect(doc).toContain('owner');
      expect(doc).toContain('admin');
    }
    expect(notes).toContain('20261216010000_add_oidc_identity');
    expect(notes).toContain('email_verified');
    expect(docker).toContain('/api/auth/callback/oidc');
    expect(docker).toContain('Instance administrator sign-in');
    expect(en.error.oidc_domain_role).toMatch(/[Oo]wner/);
    expect(nl.error.oidc_domain_role).toMatch(/beheerder/);
    expect(en.breakGlassSignIn).toBe('Instance administrator sign-in');
    expect(nl.breakGlassSignIn).toMatch(/instantiebeheerder/);
    expect(en.continueOidc).toContain('{{name}}');
    expect(nl.continueOidc).toContain('{{name}}');
  });
});
