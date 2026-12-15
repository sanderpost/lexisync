import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lexisync.js');

function startServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      requests.push({ url: req.url, body });
      handler(req, res, body);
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

describe('lexisync --format', () => {
  let home;
  let srv;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-format-'));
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

  it('sync --format sends the file and prints warnings', async () => {
    srv = await startServer((_req, res, body) => {
      const parsed = JSON.parse(body);
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          warnings: [{ message: `kept ${parsed.format}` }],
          locale: { 'default.items_one': 'one' },
        }),
      );
    });
    writeConfig();
    const file = path.join(home, 'en.po');
    fs.writeFileSync(file, 'msgid "hello"\nmsgstr "Hi"\n');
    const result = await runCli(['sync', '--format', 'po', '-f', file, '-l', 'en'], home);
    expect(result.code).toBe(0);
    const sent = JSON.parse(srv.requests[0].body);
    expect(sent.format).toBe('po');
    expect(sent.encoding).toBe('utf-8');
    expect(sent.raw).toContain('msgid "hello"');
    expect(sent.languageCode).toBe('en');
    expect(result.stderr).toContain('Warning: kept po');
    expect(result.stdout).toContain('missing plural forms (en): 0');
  });

  it('pull --format writes the file from the download API', async () => {
    srv = await startServer((req, res) => {
      expect(req.url).toContain('/api/v1/projects/p1/download');
      expect(req.url).toContain('format=csv');
      expect(req.headers['x-api-key']).toBe('sk_test');
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          files: [
            {
              filename: 'en.csv',
              encoding: 'utf-8',
              content: 'namespace,key,value\ncommon,hello,Hello\n',
              warnings: [{ message: 'extra column note' }],
            },
          ],
          locales: {
            pl: {
              'common.files_one': 'a',
              'common.files_few': 'b',
              'common.files_other': 'c',
            },
          },
        }),
      );
    });
    writeConfig();
    const out = path.join(home, 'out.csv');
    const result = await runCli(
      ['pull', '--format', 'csv', '-l', 'pl', '-o', out, '--strict-plurals'],
      home,
    );
    expect(result.code).toBe(1);
    expect(fs.readFileSync(out, 'utf8')).toContain('hello,Hello');
    expect(result.stderr).toContain('Warning: extra column note');
    expect(result.stdout).toContain('missing plural forms (pl): 1');
    expect(result.stdout).toContain('files: many');
  });
});
