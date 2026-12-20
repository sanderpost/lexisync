import { execSync } from 'node:child_process';

const SEMVER_TAG_RE = /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

export interface BuildVersionOptions {
  /** Explicit version / tag (e.g. from Docker ARG VERSION or LEXISYNC_VERSION). */
  version?: string | null;
  /** Explicit git commit SHA (e.g. from Docker ARG REVISION or LEXISYNC_REVISION). */
  revision?: string | null;
  /** Optional git runner override for tests. */
  runGit?: (args: string) => string | null;
}

function defaultRunGit(args: string): string | null {
  try {
    const out = execSync('git ' + args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Normalize a semver release tag to start with 'v' (e.g. '2.0.0' -> 'v2.0.0'). */
function normalizeReleaseTag(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || !SEMVER_TAG_RE.test(trimmed)) return null;
  return trimmed.startsWith('v') ? trimmed : 'v' + trimmed;
}

/** Extract a 7-character lowercase short SHA when the input looks like a git commit hash. */
function normalizeShortSha(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || !GIT_SHA_RE.test(trimmed)) return null;
  return trimmed.slice(0, 7).toLowerCase();
}

/**
 * Resolve the app build version shown in the sidebar footer:
 * - On tagged/release builds: the release tag (e.g. 'v2.0.0').
 * - On dev/branch builds: the 7-char short git commit hash (e.g. '18975cb').
 * - Fallback when neither env nor .git is available: 'dev'.
 */
export function resolveBuildVersion(opts: BuildVersionOptions = {}): string {
  const envVersion =
    opts.version !== undefined
      ? opts.version
      : process.env.LEXISYNC_VERSION || process.env.APP_VERSION;
  const tagFromEnv = normalizeReleaseTag(envVersion);
  if (tagFromEnv) return tagFromEnv;

  const envRevision =
    opts.revision !== undefined
      ? opts.revision
      : process.env.LEXISYNC_REVISION || process.env.GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA;
  const shaFromEnv = normalizeShortSha(envRevision);
  if (shaFromEnv) return shaFromEnv;

  const runGit = opts.runGit ?? defaultRunGit;
  const gitTag = normalizeReleaseTag(runGit('describe --tags --exact-match'));
  if (gitTag) return gitTag;

  const gitSha = normalizeShortSha(runGit('rev-parse --short=7 HEAD'));
  if (gitSha) return gitSha;

  return 'dev';
}
