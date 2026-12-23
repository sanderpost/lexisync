import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lexisync.js');

function startServer() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url, body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, created: 1, updated: 0, total: 1 }));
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
      cwd: home,
      env: { ...process.env, HOME: home, LEXISYNC_API_URL: '' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

describe('lexisync sync --release (SR-03)', () => {
  let home;
  let srv;

  beforeEach(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-sync-release-'));
    srv = await startServer();
    fs.mkdirSync(path.join(home, '.lexisync'));
    fs.writeFileSync(
      path.join(home, '.lexisync', 'config.json'),
      JSON.stringify({ apiUrl: srv.url, apiKey: 'sk_test', projectId: 'p1' }),
    );
    fs.writeFileSync(path.join(home, 'en.json'), JSON.stringify({ common: { hello: 'Hi' } }));
  });

  afterEach(async () => {
    fs.rmSync(home, { recursive: true, force: true });
    await new Promise((r) => srv.server.close(r));
  });

  it('passes --release in the /api/sync payload', async () => {
    const r = await runCli(['sync', '-f', 'en.json', '--release', '2.15.0'], home);
    expect(r.code).toBe(0);
    expect(srv.requests).toHaveLength(1);
    expect(srv.requests[0].url).toBe('/api/sync');
    expect(srv.requests[0].body.release).toBe('2.15.0');
  });

  it('omits release when --release is not given', async () => {
    const r = await runCli(['sync', '-f', 'en.json'], home);
    expect(r.code).toBe(0);
    expect(srv.requests[0].body).not.toHaveProperty('release');
  });

  it('documents --release in sync help', async () => {
    const r = await runCli(['sync', '--help'], home);
    expect(r.stdout).toContain('--release <name>');
  });
});
