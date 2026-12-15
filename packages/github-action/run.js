#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  assertInputs,
  buildCliArgs,
  childEnv,
  cliBin,
  installMarker,
  maskLine,
  outputPath,
  readInputs,
  redact,
  reusedCli,
  writeConfig,
} = require('./lib');
const { openPullRequest } = require('./pr');

function spawnCapture(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function logRedacted(log, text, secrets) {
  const clean = redact(text, secrets).trim();
  if (clean) log(clean);
}

async function installCli({ version, actionRoot, prefix, spawn, env, log, secrets }) {
  const cached = reusedCli(prefix, version);
  if (cached) {
    log(`Using the LexiSync CLI already installed for ${version}.`);
    return cached;
  }
  fs.mkdirSync(prefix, { recursive: true });
  const baseEnv = childEnv(env, '');
  if (version === 'workspace') {
    const pkg = path.join(actionRoot, 'packages', 'lexisync');
    if (!fs.existsSync(path.join(pkg, 'package.json'))) {
      throw new Error('cli-version workspace needs packages/lexisync from this action');
    }
    const packed = await spawn(
      'npm',
      ['pack', '--quiet', '--pack-destination', prefix, '--ignore-scripts'],
      {
        cwd: pkg,
        env: baseEnv,
      },
    );
    if (!packed || packed.code !== 0) {
      logRedacted(log, packed && packed.stderr, secrets);
      throw new Error('npm pack of the workspace CLI failed');
    }
    let line = String(packed.stdout || '')
      .trim()
      .split('\n')
      .map((item) => item.trim())
      .filter((item) => item.endsWith('.tgz'))
      .pop();
    if (!line) {
      line = fs.readdirSync(prefix).find((name) => name.endsWith('.tgz'));
    }
    if (!line) throw new Error('npm pack did not report a tarball');
    const tgz = path.isAbsolute(line) ? line : path.join(prefix, path.basename(line));
    const installed = await spawn(
      'npm',
      [
        'install',
        '--quiet',
        '--omit=dev',
        '--no-audit',
        '--no-fund',
        '--ignore-scripts',
        '--prefix',
        prefix,
        tgz,
      ],
      { cwd: prefix, env: baseEnv },
    );
    if (!installed || installed.code !== 0) {
      logRedacted(log, installed && installed.stderr, secrets);
      throw new Error('npm install of the workspace CLI failed');
    }
  } else {
    const installed = await spawn(
      'npm',
      [
        'install',
        '--quiet',
        '--omit=dev',
        '--no-audit',
        '--no-fund',
        '--ignore-scripts',
        '--prefix',
        prefix,
        `lexisync@${version}`,
      ],
      { cwd: prefix, env: baseEnv },
    );
    if (!installed || installed.code !== 0) {
      logRedacted(log, installed && installed.stderr, secrets);
      throw new Error(`npm install lexisync@${version} failed`);
    }
  }
  const bin = cliBin(prefix);
  if (!fs.existsSync(bin)) throw new Error('lexisync CLI was not installed');
  fs.writeFileSync(installMarker(prefix), `${version}\n`);
  log(`Installed the LexiSync CLI (${version}).`);
  return bin;
}

async function main(options = {}) {
  const env = { ...(options.env || process.env) };
  const log = options.log || ((line) => process.stdout.write(`${line}\n`));
  const run = options.spawn || spawnCapture;
  const inputs = readInputs(env);
  const secrets = [inputs.apiKey, inputs.token].filter(Boolean);

  if (env.GITHUB_ACTIONS === 'true') {
    for (const secret of secrets) log(maskLine(secret));
  }

  try {
    assertInputs(inputs);
  } catch (error) {
    log(`::error::${redact(error.message, secrets)}`);
    return 1;
  }

  if (inputs.createPr && env.GITHUB_ACTIONS !== 'true') {
    log('::error::create-pr runs on GitHub Actions.');
    return 1;
  }

  const home = options.home || env.HOME || os.homedir();
  const workspace = options.workspace || env.GITHUB_WORKSPACE || process.cwd();
  const actionRoot =
    options.actionRoot || env.LEXISYNC_ACTION_ROOT || path.resolve(__dirname, '../..');
  const prefix = options.prefix || path.join(env.RUNNER_TEMP || os.tmpdir(), 'lexisync-cli');

  try {
    writeConfig(home, {
      apiUrl: inputs.apiUrl,
      apiKey: inputs.apiKey,
      project: inputs.project,
    });
    const bin =
      options.cliBin ||
      (await installCli({
        version: inputs.cliVersion,
        actionRoot,
        prefix,
        spawn: run,
        env,
        log,
        secrets,
      }));
    const args = buildCliArgs(inputs);
    log(`lexisync ${args.join(' ')}`);
    const child = await run(bin, args, {
      cwd: workspace,
      env: childEnv(env, inputs.apiUrl),
    });
    logRedacted(log, child && child.stdout, secrets);
    logRedacted(log, child && child.stderr, secrets);
    const code = child && typeof child.code === 'number' ? child.code : 1;
    if (code !== 0) return code;

    if (!inputs.createPr) return 0;
    if (inputs.command !== 'pull') {
      log(
        'create-pr commits files written by pull. This command does not write translation files.',
      );
      return 0;
    }
    return await openPullRequest({
      spawn: run,
      workspace,
      relPath: outputPath(inputs.path),
      branch: inputs.prBranch,
      base: inputs.baseBranch,
      title: inputs.prTitle,
      message: inputs.commitMessage,
      token: inputs.token,
      repository: env.GITHUB_REPOSITORY || '',
      env: childEnv(env, inputs.apiUrl),
      log: (line) => log(redact(line, secrets)),
    });
  } catch (error) {
    log(
      `::error::${redact(error && error.message ? error.message : 'LexiSync action failed', secrets)}`,
    );
    return 1;
  }
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      const secrets = [
        process.env.INPUT_API_KEY,
        process.env.LEXISYNC_API_KEY,
        process.env.INPUT_TOKEN,
        process.env.GITHUB_TOKEN,
      ].filter(Boolean);
      const { redact } = require('./lib');
      const message = redact(
        error && error.message ? error.message : 'LexiSync action failed',
        secrets,
      );
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}

module.exports = { installCli, main, spawnCapture };
