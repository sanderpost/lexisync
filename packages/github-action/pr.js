'use strict';

const fs = require('fs');
const path = require('path');

const GIT_NAME = 'github-actions[bot]';
const GIT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

function walkFiles(abs, out) {
  if (!fs.existsSync(abs)) return;
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    out.push(abs);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const name of fs.readdirSync(abs)) {
    if (name === '.git') continue;
    walkFiles(path.join(abs, name), out);
  }
}

function snapshot(workspace, relPath) {
  const files = [];
  const absRoot = path.resolve(workspace, relPath);
  const found = [];
  walkFiles(absRoot, found);
  for (const abs of found) {
    files.push({
      rel: path.relative(workspace, abs),
      data: fs.readFileSync(abs),
    });
  }
  return files;
}

function restore(workspace, files) {
  for (const file of files) {
    const abs = path.join(workspace, file.rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, file.data);
  }
}

function gitEnv(base) {
  return {
    ...base,
    GIT_AUTHOR_NAME: GIT_NAME,
    GIT_AUTHOR_EMAIL: GIT_EMAIL,
    GIT_COMMITTER_NAME: GIT_NAME,
    GIT_COMMITTER_EMAIL: GIT_EMAIL,
    GIT_TERMINAL_PROMPT: '0',
  };
}

async function runGit(spawn, args, opts) {
  const result = await spawn('git', args, opts);
  return result || { code: 1, stdout: '', stderr: '' };
}

/**
 * Commit the files `pull` wrote onto `branch` and open a pull request.
 * The token is passed only as GH_TOKEN, never as an argument.
 */
async function openPullRequest({
  spawn,
  workspace,
  relPath,
  branch,
  base,
  title,
  message,
  token,
  repository,
  env: parentEnv,
  log,
}) {
  const saved = snapshot(workspace, relPath);
  if (!saved.length) {
    log('No translation files to commit.');
    return 0;
  }

  const env = gitEnv(parentEnv || {});
  const gitOpts = { cwd: workspace, env };

  // Drop the pulled files from the current branch so checkout can move, then put them back.
  const cleaned = await runGit(spawn, ['checkout', '--force', 'HEAD', '--', relPath], gitOpts);
  if (cleaned.code !== 0 && cleaned.code !== 1) {
    log('Could not reset the translation path before switching branch.');
    return cleaned.code || 1;
  }
  await runGit(spawn, ['clean', '-fd', '--', relPath], gitOpts);

  const fetched = await runGit(
    spawn,
    ['fetch', '--no-tags', 'origin', `refs/heads/${branch}:refs/remotes/origin/${branch}`],
    gitOpts,
  );
  const remote = await runGit(
    spawn,
    ['rev-parse', '--verify', '--quiet', `origin/${branch}`],
    gitOpts,
  );
  const start = remote.code === 0 ? `origin/${branch}` : 'HEAD';
  if (fetched.code !== 0 && remote.code !== 0) {
    log(`No remote branch ${branch} yet; opening it from the current checkout.`);
  }
  const switched = await runGit(spawn, ['checkout', '-B', branch, start], gitOpts);
  if (switched.code !== 0) {
    log('Could not switch to the translation branch.');
    return switched.code || 1;
  }

  restore(workspace, saved);
  const added = await runGit(spawn, ['add', '--', relPath], gitOpts);
  if (added.code !== 0) {
    log('Could not stage translation files.');
    return added.code || 1;
  }
  const diff = await runGit(spawn, ['diff', '--cached', '--quiet'], gitOpts);
  if (diff.code === 0) {
    log('No translation changes to commit.');
    return 0;
  }
  if (diff.code !== 1) {
    log('Could not read the staged translation diff.');
    return diff.code || 1;
  }

  const committed = await runGit(
    spawn,
    ['-c', 'commit.gpgsign=false', 'commit', '-m', message],
    gitOpts,
  );
  if (committed.code !== 0) {
    log('Could not commit translation files.');
    return committed.code || 1;
  }

  const pushed = await runGit(spawn, ['push', '--set-upstream', 'origin', branch], gitOpts);
  if (pushed.code !== 0) {
    log(
      `Push of ${branch} was rejected. The remote branch is not a fast-forward, so nothing was force-pushed.`,
    );
    return pushed.code || 1;
  }

  const ghEnv = { ...env, GH_TOKEN: token };
  const repoArgs = repository ? ['--repo', repository] : [];
  const listed = await spawn(
    'gh',
    ['pr', 'list', '--head', branch, '--base', base, '--json', 'number', ...repoArgs],
    { cwd: workspace, env: ghEnv },
  );
  const existing = parsePrNumber(listed && listed.stdout);
  if (existing) {
    log(`Updated pull request #${existing}.`);
    return 0;
  }
  if (listed && listed.code !== 0) {
    log('Could not list pull requests.');
    return listed.code || 1;
  }

  const body = [
    'Translations updated by the LexiSync action.',
    '',
    `- command: pull`,
    `- path: ${relPath}`,
  ].join('\n');
  const created = await spawn(
    'gh',
    [
      'pr',
      'create',
      '--base',
      base,
      '--head',
      branch,
      '--title',
      title,
      '--body',
      body,
      ...repoArgs,
    ],
    { cwd: workspace, env: ghEnv },
  );
  if (!created || created.code !== 0) {
    log('Could not open a pull request. The branch was pushed.');
    return (created && created.code) || 1;
  }
  log('Opened a pull request with the updated translations.');
  return 0;
}

function parsePrNumber(stdout) {
  try {
    const rows = JSON.parse(String(stdout || '[]'));
    const number = rows && rows[0] && rows[0].number;
    return Number.isInteger(number) ? String(number) : '';
  } catch {
    return '';
  }
}

module.exports = { openPullRequest, parsePrNumber, snapshot, restore };
