import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lexisync.js');

function startServer(responseBody) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url, body });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(responseBody));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, requests, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function runCli(args, home) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, HOME: home, LEXISYNC_API_URL: '' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

describe('lexisync init', () => {
  let home;
  let srv;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-init-'));
  });

  afterEach(async () => {
    fs.rmSync(home, { recursive: true, force: true });
    if (srv) await new Promise((r) => srv.server.close(r));
    srv = undefined;
  });

  const readConfig = () =>
    JSON.parse(fs.readFileSync(path.join(home, '.lexisync', 'config.json'), 'utf8'));

  it('stores the keys of a newly created organization', async () => {
    srv = await startServer({
      id: 'org_new',
      apiKey: 'sk_new_secret',
      publicApiKey: 'pk_new_public',
    });
    const r = await runCli(['init', '-n', 'Acme', '-u', srv.url], home);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Success.');
    expect(readConfig()).toMatchObject({
      organizationId: 'org_new',
      apiKey: 'sk_new_secret',
      publicApiKey: 'pk_new_public',
    });
  });

  it('explains that an existing organization key is not retrievable and exits non-zero without --api-key', async () => {
    srv = await startServer({ id: 'org_old', apiKey: null, publicApiKey: null, reused: true });
    fs.mkdirSync(path.join(home, '.lexisync'));
    fs.writeFileSync(
      path.join(home, '.lexisync', 'config.json'),
      JSON.stringify({ apiKey: 'sk_previous', publicApiKey: 'pk_previous' }),
    );
    const r = await runCli(['init', '-n', 'Acme', '-u', srv.url], home);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(
      `Organization exists, key not retrievable; create/rotate one at ${srv.url}/settings/api-keys or pass --api-key <key>.`,
    );
    expect(r.stdout).not.toContain('Success.');
    // Previously stored keys are kept, not overwritten with null.
    expect(readConfig()).toMatchObject({
      organizationId: 'org_old',
      apiKey: 'sk_previous',
      publicApiKey: 'pk_previous',
    });
  });

  it('stores --api-key for an existing organization and exits zero', async () => {
    srv = await startServer({ id: 'org_old', apiKey: null, publicApiKey: null, reused: true });
    const r = await runCli(['init', '-n', 'Acme', '-u', srv.url, '--api-key', 'sk_given'], home);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(
      `Organization exists, key not retrievable; create/rotate one at ${srv.url}/settings/api-keys or pass --api-key <key>.`,
    );
    const cfg = readConfig();
    expect(cfg).toMatchObject({ organizationId: 'org_old', apiKey: 'sk_given' });
    expect(cfg.publicApiKey ?? null).toBeNull();
  });
});
