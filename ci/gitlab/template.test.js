import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lexisync.gitlab-ci.yml');

describe('GitLab template', () => {
  const yaml = fs.readFileSync(file, 'utf8');

  it('offers the same variables as the GitHub Action and does not print the key', () => {
    for (const name of [
      'LEXISYNC_API_URL',
      'LEXISYNC_API_KEY',
      'LEXISYNC_PROJECT',
      'LEXISYNC_COMMAND',
      'LEXISYNC_FORMAT',
      'LEXISYNC_PATH',
      'LEXISYNC_LANGUAGE',
      'LEXISYNC_NAMESPACE',
      'LEXISYNC_VERSION',
      'LEXISYNC_CLI_VERSION',
    ]) {
      expect(yaml).toContain(name);
    }
    expect(yaml).toContain('packages/github-action/run.js');
    expect(yaml).toContain('locales/{lng}.json');
    expect(yaml).toContain('workspace');
    expect(yaml).not.toMatch(/echo\s+.*LEXISYNC_API_KEY/);
    expect(yaml).not.toMatch(/printenv/);
  });
});
