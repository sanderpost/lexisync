'use strict';

const fs = require('fs');
const path = require('path');

const COMMANDS = new Set(['sync', 'pull', 'publish']);

/** npm dist-tag or exact version. `workspace` uses the CLI shipped with this action. */
const CLI_VERSION = /^(?:workspace|\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/;

function pick(env, inputName, gitlabName) {
  const fromInput = env[inputName];
  if (fromInput !== undefined && fromInput !== '') return String(fromInput);
  const fromGitlab = env[gitlabName];
  if (fromGitlab !== undefined && fromGitlab !== '') return String(fromGitlab);
  return '';
}

function isEnabled(value) {
  return ['1', 'true', 'yes'].includes(String(value || '').toLowerCase());
}

function readInputs(env) {
  return {
    command: pick(env, 'INPUT_COMMAND', 'LEXISYNC_COMMAND').trim(),
    format: pick(env, 'INPUT_FORMAT', 'LEXISYNC_FORMAT').trim(),
    path: pick(env, 'INPUT_PATH', 'LEXISYNC_PATH').trim(),
    apiUrl: pick(env, 'INPUT_API_URL', 'LEXISYNC_API_URL').trim(),
    apiKey: pick(env, 'INPUT_API_KEY', 'LEXISYNC_API_KEY'),
    project: pick(env, 'INPUT_PROJECT', 'LEXISYNC_PROJECT').trim(),
    language: pick(env, 'INPUT_LANGUAGE', 'LEXISYNC_LANGUAGE').trim(),
    namespace: pick(env, 'INPUT_NAMESPACE', 'LEXISYNC_NAMESPACE').trim(),
    version: pick(env, 'INPUT_VERSION', 'LEXISYNC_VERSION').trim(),
    cliVersion: pick(env, 'INPUT_CLI_VERSION', 'LEXISYNC_CLI_VERSION').trim() || 'workspace',
    createPr: isEnabled(pick(env, 'INPUT_CREATE_PR', 'LEXISYNC_CREATE_PR')),
    prBranch: pick(env, 'INPUT_PR_BRANCH', 'LEXISYNC_PR_BRANCH').trim() || 'lexisync/translations',
    prTitle:
      pick(env, 'INPUT_PR_TITLE', 'LEXISYNC_PR_TITLE').trim() || 'chore: update translations',
    commitMessage:
      pick(env, 'INPUT_COMMIT_MESSAGE', 'LEXISYNC_COMMIT_MESSAGE').trim() ||
      'chore: update translations from LexiSync',
    token: pick(env, 'INPUT_TOKEN', 'LEXISYNC_TOKEN') || env.GITHUB_TOKEN || '',
    baseBranch: pick(env, 'INPUT_BASE_BRANCH', 'LEXISYNC_BASE_BRANCH').trim() || 'main',
  };
}

function assertToken(name, value) {
  if (!value) return;
  if (/[\s\u0000-\u001f]/.test(value)) {
    throw new Error(`${name} contains unsupported characters`);
  }
}

function assertText(name, value) {
  if (!value) return;
  if (/[\u0000-\u001f]/.test(value)) {
    throw new Error(`${name} contains unsupported characters`);
  }
}

function assertPath(value) {
  if (!value) throw new Error('path is required');
  if (value.startsWith('-') || value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) {
    throw new Error('path must be a relative path inside the workspace');
  }
  if (/[\u0000-\u001f]/.test(value) || value.split(/[\\/]/).includes('..')) {
    throw new Error('path must stay inside the workspace');
  }
}

function assertUrl(value) {
  if (!value) throw new Error('api-url is required');
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('api-url must be an http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('api-url must be an http(s) URL');
  }
  if (parsed.username || parsed.password) {
    throw new Error('api-url must not include credentials');
  }
}

function assertBranch(name) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(name) ||
    name.includes('..') ||
    name.endsWith('/') ||
    name.includes('//') ||
    name.includes('@{')
  ) {
    throw new Error('pr-branch contains unsupported characters');
  }
}

function assertInputs(inputs) {
  if (!COMMANDS.has(inputs.command)) {
    throw new Error('command must be sync, pull or publish');
  }
  assertUrl(inputs.apiUrl);
  if (!inputs.apiKey) throw new Error('api-key is required');
  assertToken('api-key', inputs.apiKey);
  if (!inputs.project) throw new Error('project is required');
  assertToken('project', inputs.project);
  assertToken('format', inputs.format);
  assertToken('language', inputs.language);
  assertToken('namespace', inputs.namespace);
  assertToken('version', inputs.version);
  if (!CLI_VERSION.test(inputs.cliVersion)) {
    throw new Error('cli-version must be workspace or a version such as 1.1.0');
  }
  if (inputs.command === 'sync' || inputs.command === 'pull') assertPath(inputs.path);
  if (inputs.createPr) {
    assertBranch(inputs.prBranch);
    assertToken('base-branch', inputs.baseBranch);
    assertText('pr-title', inputs.prTitle);
    assertText('commit-message', inputs.commitMessage);
    if (!inputs.token) throw new Error('create-pr needs a token (GITHUB_TOKEN)');
  }
}

/** Arguments for the lexisync CLI. Language is omitted when empty so `{lng}` is not filtered. */
function buildCliArgs(inputs) {
  const args = [inputs.command, '-p', inputs.project];
  if (inputs.command === 'sync') {
    args.push('-f', inputs.path);
    if (inputs.format) args.push('--format', inputs.format);
    if (inputs.language) args.push('-l', inputs.language);
  } else if (inputs.command === 'pull') {
    args.push('-o', inputs.path);
    if (inputs.format) args.push('--format', inputs.format);
    if (inputs.namespace) args.push('-n', inputs.namespace);
    if (inputs.language) args.push('-l', inputs.language);
    if (inputs.version) args.push('-v', inputs.version);
  } else if (inputs.version) {
    args.push('-v', inputs.version);
  }
  return args;
}

function escapeCommand(value) {
  return String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function maskLine(secret) {
  return `::add-mask::${escapeCommand(secret)}`;
}

function redact(text, secrets) {
  let out = String(text ?? '');
  const unique = [...new Set(secrets.filter((secret) => secret && String(secret).length >= 4))];
  unique.sort((a, b) => b.length - a.length);
  for (const secret of unique) out = out.split(secret).join('***');
  return out;
}

function childEnv(env, apiUrl) {
  const next = { ...env };
  for (const name of [
    'INPUT_API_KEY',
    'LEXISYNC_API_KEY',
    'INPUT_TOKEN',
    'LEXISYNC_TOKEN',
    'GH_TOKEN',
    'GITHUB_TOKEN',
  ]) {
    delete next[name];
  }
  if (apiUrl) next.LEXISYNC_API_URL = apiUrl;
  next.NPM_CONFIG_UPDATE_NOTIFIER = 'false';
  next.GIT_TERMINAL_PROMPT = '0';
  return next;
}

function writeConfig(home, { apiUrl, apiKey, project }) {
  const dir = path.join(home, '.lexisync');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'config.json');
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') data = {};
  } catch {
    data = {};
  }
  data.apiUrl = apiUrl;
  data.apiKey = apiKey;
  if (project) data.projectId = project;
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(dir, 0o700);
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows may refuse chmod; the file is still written.
  }
  return file;
}

/** Directory or file, relative to the workspace, that `pull` writes. */
function outputPath(filePath) {
  const concrete = filePath.replaceAll('{lng}', 'placeholder');
  const dir = path.posix.dirname(concrete.replaceAll('\\', '/'));
  if (!dir || dir === '.') return path.posix.basename(concrete.replaceAll('\\', '/'));
  return dir;
}

function installMarker(prefix) {
  return path.join(prefix, '.cli-version');
}

function cliBin(prefix) {
  return path.join(prefix, 'node_modules', '.bin', 'lexisync');
}

function reusedCli(prefix, version) {
  const bin = cliBin(prefix);
  const marker = installMarker(prefix);
  if (!fs.existsSync(bin) || !fs.existsSync(marker)) return '';
  if (fs.readFileSync(marker, 'utf8').trim() !== version) return '';
  return bin;
}

module.exports = {
  CLI_VERSION,
  assertBranch,
  assertInputs,
  buildCliArgs,
  childEnv,
  cliBin,
  escapeCommand,
  installMarker,
  isEnabled,
  maskLine,
  outputPath,
  pick,
  readInputs,
  redact,
  reusedCli,
  writeConfig,
};
