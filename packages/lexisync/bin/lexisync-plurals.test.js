import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lexisync.js');

const POLISH = {
  files_one: '{{count}} plik',
  files_few: '{{count}} pliki',
  files_other: '{{count}} pliku',
  title: 'Tytuł',
};

function startServer(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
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

describe('lexisync plural summary', () => {
  let home;
  let srv;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-plurals-'));
  });

  afterEach(async () => {
    fs.rmSync(home, { recursive: true, force: true });
    if (srv) await new Promise((r) => srv.server.close(r));
    srv = undefined;
  });

  function writeConfig() {
    fs.mkdirSync(path.join(home, '.lexisync'));
    fs.writeFileSync(
      path.join(home, '.lexisync', 'config.json'),
      JSON.stringify({ apiUrl: srv.url, apiKey: 'sk_test', projectId: 'p1' }),
    );
  }

  it('sync prints the missing forms and exits 0 unless --strict-plurals', async () => {
    srv = await startServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, keys: 3 }));
    });
    writeConfig();
    const file = path.join(home, 'pl.json');
    fs.writeFileSync(file, JSON.stringify(POLISH));

    const warn = await runCli(['sync', '-f', file, '-l', 'pl'], home);
    expect(warn.code).toBe(0);
    expect(warn.stdout).toContain('Sync complete:');
    expect(warn.stdout).toContain('missing plural forms (pl): 1');
    expect(warn.stdout).toContain('  files: many');

    const strict = await runCli(['sync', '-f', file, '-l', 'pl', '--strict-plurals'], home);
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain('  files: many');

    const complete = {
      files_one: 'a',
      files_few: 'b',
      files_many: 'c',
      files_other: 'd',
    };
    fs.writeFileSync(file, JSON.stringify(complete));
    const ok = await runCli(['sync', '-f', file, '-l', 'pl', '--strict-plurals'], home);
    expect(ok.code).toBe(0);
    expect(ok.stdout).toContain('missing plural forms (pl): 0');
  });

  it('a failed sync does not print a plural summary', async () => {
    srv = await startServer((req, res) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'nope' }));
    });
    writeConfig();
    const file = path.join(home, 'pl.json');
    fs.writeFileSync(file, JSON.stringify(POLISH));
    const r = await runCli(['sync', '-f', file, '-l', 'pl', '--strict-plurals'], home);
    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain('missing plural forms');
    expect(r.stderr).toContain('nope');
  });

  it('pull prints the summary for the downloaded language', async () => {
    srv = await startServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url.includes('/cdn/')) res.end(JSON.stringify(POLISH));
      else res.end(JSON.stringify({ error: 'unexpected' }));
    });
    writeConfig();
    const out = path.join(home, 'out.json');
    const warn = await runCli(['pull', '-l', 'pl', '-o', out], home);
    expect(warn.code).toBe(0);
    expect(warn.stdout).toContain('missing plural forms (pl): 1');
    expect(warn.stdout).toContain('  files: many');
    expect(JSON.parse(fs.readFileSync(out, 'utf8'))).toMatchObject(POLISH);

    const strict = await runCli(['pull', '-l', 'pl', '-o', out, '--strict-plurals'], home);
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain('missing plural forms (pl): 1');
  });
});
