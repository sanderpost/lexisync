import { describe, expect, it } from 'vitest';
import { resolveBuildVersion } from './build-version';

describe('resolveBuildVersion', () => {
  it('returns normalized release tag when VERSION is a semver tag', () => {
    expect(resolveBuildVersion({ version: 'v2.0.0', revision: '18975cb1234567' })).toBe('v2.0.0');
    expect(resolveBuildVersion({ version: '2.0.0', revision: '18975cb1234567' })).toBe('v2.0.0');
    expect(resolveBuildVersion({ version: '2.1.0-rc.1', revision: '18975cb1234567' })).toBe(
      'v2.1.0-rc.1',
    );
  });

  it('returns 7-char short SHA when VERSION is non-release and REVISION is a SHA', () => {
    expect(
      resolveBuildVersion({
        version: 'main',
        revision: '18975CB999999999999999999999999999999999',
      }),
    ).toBe('18975cb');
    expect(resolveBuildVersion({ version: 'dev', revision: 'abcdef1' })).toBe('abcdef1');
  });

  it('falls back to git exact tag when env vars are unset', () => {
    const runGit = (args: string) => (args.startsWith('describe') ? 'v2.0.0' : '18975cb');
    expect(resolveBuildVersion({ version: null, revision: null, runGit })).toBe('v2.0.0');
  });

  it('falls back to git short commit hash when HEAD is not tagged', () => {
    const runGit = (args: string) => (args.startsWith('describe') ? null : '18975cb');
    expect(resolveBuildVersion({ version: null, revision: null, runGit })).toBe('18975cb');
  });

  it('returns dev when neither env vars nor git are available', () => {
    const runGit = () => null;
    expect(resolveBuildVersion({ version: 'dev', revision: 'unknown', runGit })).toBe('dev');
    expect(resolveBuildVersion({ version: null, revision: null, runGit })).toBe('dev');
  });
});
