import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildCliArgs, maskLine, outputPath, readInputs, redact, writeConfig } = require('./lib.js');
const { installCli, main } = require('./run.js');
const { parsePrNumber } = require('./pr.js');

const SECRET = 'sk_super_secret_value_0123456789abcdef';

function git(cwd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`git ${args.join(' ')} (${code}): ${stderr}`));
      else resolve();
    });
  });
}

describe('action inputs', () => {
  it('builds pull args for a {lng} pattern without pinning a language', () => {
    const inputs = readInputs({
      INPUT_COMMAND: 'pull',
      INPUT_FORMAT: 'json-nested',
      INPUT_PATH: 'locales/{lng}.json',
      INPUT_API_URL: 'https://lexisync.example.com',
      INPUT_API_KEY: SECRET,
      INPUT_PROJECT: 'proj_1',
      INPUT_CLI_VERSION: '',
    });
    expect(inputs.cliVersion).toBe('workspace');
    expect(inputs.language).toBe('');
    expect(buildCliArgs(inputs)).toEqual([
      'pull',
      '-p',
      'proj_1',
      '-o',
      'locales/{lng}.json',
      '--format',
      'json-nested',
    ]);
    expect(outputPath(inputs.path)).toBe('locales');
  });

  it('passes language, namespace and version only when they are set', () => {
    const inputs = readInputs({
      LEXISYNC_COMMAND: 'sync',
      LEXISYNC_PATH: 'locales/{lng}.po',
      LEXISYNC_FORMAT: 'po',
      LEXISYNC_API_URL: 'http://127.0.0.1:3000',
      LEXISYNC_API_KEY: SECRET,
      LEXISYNC_PROJECT: 'proj_1',
      LEXISYNC_LANGUAGE: 'nl',
      LEXISYNC_NAMESPACE: 'common',
      LEXISYNC_VERSION: 'production',
    });
    expect(buildCliArgs(inputs)).toEqual([
      'sync',
      '-p',
      'proj_1',
      '-f',
      'locales/{lng}.po',
      '--format',
      'po',
      '-l',
      'nl',
    ]);
    inputs.command = 'publish';
    expect(buildCliArgs(inputs)).toEqual(['publish', '-p', 'proj_1', '-v', 'production']);
  });

  it('prefers the GitHub input over the GitLab variable', () => {
    const inputs = readInputs({
      INPUT_COMMAND: 'pull',
      LEXISYNC_COMMAND: 'sync',
      INPUT_API_KEY: 'from-input',
      LEXISYNC_API_KEY: 'from-gitlab',
    });
    expect(inputs.command).toBe('pull');
    expect(inputs.apiKey).toBe('from-input');
  });

  it('rejects a command, a cli version, a path, or a URL that could leak or inject', async () => {
    const base = {
      INPUT_COMMAND: 'pull',
      INPUT_PATH: 'locales/{lng}.json',
      INPUT_API_URL: 'https://lexisync.example.com',
      INPUT_API_KEY: SECRET,
      INPUT_PROJECT: 'proj_1',
    };
    const logs = [];
    expect(await main({ env: { ...base, INPUT_COMMAND: 'exec' }, log: (l) => logs.push(l) })).toBe(
      1,
    );
    expect(logs.join('\n')).toContain('command must be sync, pull or publish');
    expect(logs.join('\n')).not.toContain(SECRET);

    expect(
      await main({
        env: { ...base, INPUT_CLI_VERSION: '1.1.0;touch /tmp/pwn' },
        log: () => {},
      }),
    ).toBe(1);
    expect(await main({ env: { ...base, INPUT_PATH: '../secrets.json' }, log: () => {} })).toBe(1);
    expect(
      await main({
        env: { ...base, INPUT_API_URL: 'https://user:sk_password@lexisync.example.com' },
        log: () => {},
      }),
    ).toBe(1);
    expect(await main({ env: { ...base, INPUT_API_KEY: '' }, log: () => {} })).toBe(1);
  });

  it('redacts secrets and escapes the mask command', () => {
    expect(redact(`key ${SECRET} and ${SECRET}`, [SECRET, 'sk_'])).toBe('key *** and ***');
    expect(maskLine('a%b\nc')).toBe('::add-mask::a%25b%0Ac');
    expect(parsePrNumber('[{"number":12}]')).toBe('12');
    expect(parsePrNumber('nope')).toBe('');
    expect(parsePrNumber('[]')).toBe('');
  });
});

describe('action runner', () => {
  let home;
  let workspace;
  let prefix;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-action-home-'));
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-action-work-'));
    prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-action-prefix-'));
  });

  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(prefix, { recursive: true, force: true });
  });

  function env(extra = {}) {
    return {
      HOME: home,
      PATH: process.env.PATH,
      INPUT_COMMAND: 'pull',
      INPUT_FORMAT: 'json-nested',
      INPUT_PATH: 'locales/{lng}.json',
      INPUT_API_URL: 'https://lexisync.example.com',
      INPUT_API_KEY: SECRET,
      INPUT_PROJECT: 'proj_1',
      INPUT_CLI_VERSION: 'workspace',
      ...extra,
    };
  }

  it('writes the key into the CLI config and never prints it', async () => {
    const cli = path.join(home, 'fake-lexisync.js');
    const seen = path.join(home, 'seen.json');
    fs.writeFileSync(
      cli,
      `#!/usr/bin/env node
const fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(process.env.HOME + '/.lexisync/config.json', 'utf8'));
fs.writeFileSync(process.env.SEEN, JSON.stringify({
  argv: process.argv.slice(2),
  envKey: Object.keys(process.env).filter((name) => /KEY|TOKEN/i.test(name)),
  apiUrl: process.env.LEXISYNC_API_URL || '',
}));
console.log('seen ' + cfg.apiKey);
process.stderr.write('err ' + cfg.apiKey);
`,
    );
    fs.chmodSync(cli, 0o755);
    const logs = [];
    const code = await main({
      env: { ...env(), GITHUB_ACTIONS: 'true', SEEN: seen },
      home,
      workspace,
      cliBin: cli,
      log: (line) => logs.push(line),
    });
    expect(code).toBe(0);
    const text = logs.join('\n');
    expect(text).toContain('seen ***');
    expect(text).toContain('err ***');
    expect(logs[0]).toBe(`::add-mask::${SECRET}`);
    expect(text.replace(logs[0], '')).not.toContain(SECRET);
    const recorded = JSON.parse(fs.readFileSync(seen, 'utf8'));
    expect(recorded.argv).toEqual([
      'pull',
      '-p',
      'proj_1',
      '-o',
      'locales/{lng}.json',
      '--format',
      'json-nested',
    ]);
    expect(recorded.envKey).not.toContain('INPUT_API_KEY');
    expect(recorded.envKey).not.toContain('LEXISYNC_API_KEY');
    expect(recorded.apiUrl).toBe('https://lexisync.example.com');
    const raw = fs.readFileSync(path.join(home, '.lexisync', 'config.json'));
    expect(JSON.parse(raw).apiKey).toBe(SECRET);
    expect(fs.statSync(path.join(home, '.lexisync', 'config.json')).mode & 0o777).toBe(0o600);
  });

  it('stops when the CLI fails and still redacts its output', async () => {
    const cli = path.join(home, 'fail.js');
    fs.writeFileSync(
      cli,
      `#!/usr/bin/env node\nconsole.log('nope ${SECRET}');\nprocess.exit(2);\n`,
    );
    fs.chmodSync(cli, 0o755);
    const logs = [];
    const code = await main({
      env: env(),
      home,
      workspace,
      cliBin: cli,
      log: (line) => logs.push(line),
    });
    expect(code).toBe(2);
    expect(logs.join('\n')).toContain('nope ***');
    expect(logs.join('\n')).not.toContain(SECRET);
  });

  it('installs the workspace CLI once and reuses it', async () => {
    const actionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-action-root-'));
    const pkg = path.join(actionRoot, 'packages', 'lexisync');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"lexisync","version":"0.0.0"}\n');
    const calls = [];
    const spawnFake = async (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'pack') {
        fs.writeFileSync(path.join(prefix, 'lexisync-0.0.0.tgz'), 'tarball');
        return { code: 0, stdout: 'lexisync-0.0.0.tgz\n', stderr: '' };
      }
      const binDir = path.join(prefix, 'node_modules', '.bin');
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, 'lexisync'), '#!/bin/sh\n');
      return { code: 0, stdout: '', stderr: '' };
    };
    const logs = [];
    const bin = await installCli({
      version: 'workspace',
      actionRoot,
      prefix,
      spawn: spawnFake,
      env: { INPUT_API_KEY: SECRET },
      log: (line) => logs.push(line),
      secrets: [SECRET],
    });
    expect(bin).toBe(path.join(prefix, 'node_modules', '.bin', 'lexisync'));
    expect(calls.some((args) => args.includes(`leak ${SECRET}`))).toBe(false);
    const again = await installCli({
      version: 'workspace',
      actionRoot,
      prefix,
      spawn: async () => {
        throw new Error('should reuse');
      },
      env: {},
      log: (line) => logs.push(line),
      secrets: [],
    });
    expect(again).toBe(bin);
    expect(logs.some((line) => line.includes('already installed'))).toBe(true);

    const npmCalls = [];
    await installCli({
      version: '1.1.0',
      actionRoot,
      prefix: fs.mkdtempSync(path.join(os.tmpdir(), 'lx-npm-')),
      spawn: async (cmd, args) => {
        npmCalls.push(args);
        const dir = args[args.indexOf('--prefix') + 1];
        const binDir = path.join(dir, 'node_modules', '.bin');
        fs.mkdirSync(binDir, { recursive: true });
        fs.writeFileSync(path.join(binDir, 'lexisync'), '#!/bin/sh\n');
        return { code: 0, stdout: '', stderr: `note ${SECRET}` };
      },
      env: {},
      log: () => {},
      secrets: [SECRET],
    });
    expect(npmCalls[0]).toContain('lexisync@1.1.0');
    expect(npmCalls[0]).not.toContain(SECRET);
    fs.rmSync(actionRoot, { recursive: true, force: true });
  });

  it('reports an install failure without the API key', async () => {
    const logs = [];
    const code = await main({
      env: env({ INPUT_CLI_VERSION: '9.9.9' }),
      home,
      workspace,
      prefix,
      spawn: async () => ({ code: 1, stdout: '', stderr: `registry said ${SECRET}` }),
      log: (line) => logs.push(line),
    });
    expect(code).toBe(1);
    expect(logs.join('\n')).toContain('npm install lexisync@9.9.9 failed');
    expect(logs.join('\n')).toContain('registry said ***');
    expect(logs.join('\n')).not.toContain(SECRET);
  });

  it('commits a pull onto a branch and opens a pull request without the key in git or gh', async () => {
    const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-origin-'));
    await git(origin, ['init', '--bare', '-b', 'main']);
    await git(workspace, ['init', '-b', 'main']);
    await git(workspace, ['config', 'user.email', 'test@example.com']);
    await git(workspace, ['config', 'user.name', 'test']);
    fs.writeFileSync(path.join(workspace, 'README.md'), 'hi\n');
    await git(workspace, ['add', 'README.md']);
    await git(workspace, ['commit', '-m', 'init']);
    await git(workspace, ['remote', 'add', 'origin', origin]);
    await git(workspace, ['push', '-u', 'origin', 'main']);

    const ghLog = path.join(home, 'gh.log');
    const binDir = path.join(home, 'bin');
    fs.mkdirSync(binDir);
    fs.writeFileSync(
      path.join(binDir, 'gh'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "$GH_LOG"
env | awk -F= '/KEY|TOKEN/ {print $1}' >> "$GH_LOG"
if [ "$1" = "pr" ] && [ "$2" = "list" ]; then echo '[]'; exit 0; fi
exit 0
`,
    );
    fs.chmodSync(path.join(binDir, 'gh'), 0o755);

    const cli = path.join(home, 'pull.js');
    fs.writeFileSync(
      cli,
      `#!/usr/bin/env node
const fs = require('fs');
fs.mkdirSync('locales', { recursive: true });
fs.writeFileSync('locales/en.json', '{"common":{"hello":"Hello"}}\\n');
fs.writeFileSync('locales/nl.json', '{"common":{"hello":"Hallo"}}\\n');
const cfg = JSON.parse(fs.readFileSync(process.env.HOME + '/.lexisync/config.json', 'utf8'));
if (JSON.stringify(process.env).includes(cfg.apiKey)) process.exit(9);
`,
    );
    fs.chmodSync(cli, 0o755);

    const logs = [];
    const code = await main({
      env: {
        ...env({
          INPUT_CREATE_PR: 'true',
          INPUT_TOKEN: 'ghp_test_token_value',
          GITHUB_ACTIONS: 'true',
          GH_LOG: ghLog,
          PATH: `${binDir}:${process.env.PATH}`,
        }),
      },
      home,
      workspace,
      cliBin: cli,
      log: (line) => logs.push(line),
    });
    const text = logs.join('\n');
    const visible = logs.filter((line) => !line.startsWith('::add-mask::')).join('\n');
    expect(code, text).toBe(0);
    expect(text).toContain(`::add-mask::${SECRET}`);
    expect(text).toContain('::add-mask::ghp_test_token_value');
    expect(visible).toContain('Opened a pull request');
    expect(visible).not.toContain(SECRET);
    expect(visible).not.toContain('ghp_test_token_value');

    const branchFile = await gitShow('locales/en.json');
    expect(branchFile).toContain('Hello');
    await git(workspace, ['checkout', 'main']);
    expect(fs.existsSync(path.join(workspace, 'locales', 'en.json'))).toBe(false);

    const ghText = fs.readFileSync(ghLog, 'utf8');
    expect(ghText).toContain('pr create');
    expect(ghText).toContain('--head lexisync/translations');
    expect(ghText).not.toContain(SECRET);
    expect(ghText).not.toContain('ghp_test_token_value');
    expect(ghText).toContain('GH_TOKEN');
    expect(ghText).not.toContain('INPUT_API_KEY');
    fs.rmSync(origin, { recursive: true, force: true });

    async function gitShow(file) {
      return new Promise((resolve, reject) => {
        const child = spawn('git', ['show', `lexisync/translations:${file}`], {
          cwd: workspace,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => {
          stdout += chunk;
        });
        child.stderr.on('data', (chunk) => {
          stderr += chunk;
        });
        child.on('close', (status) => (status === 0 ? resolve(stdout) : reject(new Error(stderr))));
      });
    }
  });

  it('does not open a pull request when pull changes nothing', async () => {
    await git(workspace, ['init', '-b', 'main']);
    await git(workspace, ['config', 'user.email', 'test@example.com']);
    await git(workspace, ['config', 'user.name', 'test']);
    fs.mkdirSync(path.join(workspace, 'locales'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'locales', 'en.json'), '{"common":{"hello":"Hello"}}\n');
    await git(workspace, ['add', 'locales']);
    await git(workspace, ['commit', '-m', 'locales']);

    const cli = path.join(home, 'same.js');
    fs.writeFileSync(
      cli,
      `#!/usr/bin/env node
const fs = require('fs');
fs.writeFileSync('locales/en.json', '{"common":{"hello":"Hello"}}\\n');
`,
    );
    fs.chmodSync(cli, 0o755);
    const logs = [];
    const code = await main({
      env: env({
        INPUT_CREATE_PR: 'true',
        INPUT_TOKEN: 'ghp_test_token_value',
        GITHUB_ACTIONS: 'true',
      }),
      home,
      workspace,
      cliBin: cli,
      log: (line) => logs.push(line),
    });
    expect(code).toBe(0);
    const visible = logs.filter((line) => !line.startsWith('::add-mask::')).join('\n');
    expect(visible).toContain('No translation changes to commit.');
    expect(visible).not.toContain('ghp_test_token_value');
    expect(visible).not.toContain(SECRET);
  });

  it('refuses create-pr outside GitHub Actions', async () => {
    const logs = [];
    const code = await main({
      env: env({ INPUT_CREATE_PR: 'true', INPUT_TOKEN: 'ghp_test_token_value' }),
      log: (line) => logs.push(line),
    });
    expect(code).toBe(1);
    expect(logs.join('\n')).toContain('create-pr runs on GitHub Actions');
    expect(logs.join('\n')).not.toContain('ghp_test_token_value');
  });
});

describe('config file', () => {
  it('keeps other settings and stores the key only in the file', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-cfg-'));
    fs.mkdirSync(path.join(home, '.lexisync'));
    fs.writeFileSync(
      path.join(home, '.lexisync', 'config.json'),
      JSON.stringify({ organizationId: 'org_1' }),
    );
    writeConfig(home, { apiUrl: 'https://lexisync.example.com', apiKey: SECRET, project: 'p1' });
    const data = JSON.parse(fs.readFileSync(path.join(home, '.lexisync', 'config.json'), 'utf8'));
    expect(data).toEqual({
      organizationId: 'org_1',
      apiUrl: 'https://lexisync.example.com',
      apiKey: SECRET,
      projectId: 'p1',
    });
    fs.rmSync(home, { recursive: true, force: true });
  });
});
