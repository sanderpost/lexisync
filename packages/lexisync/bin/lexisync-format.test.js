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

  it('sync {lng} uploads every matching language, and -l filters', async () => {
    srv = await startServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, warnings: [], locale: {} }));
    });
    writeConfig();
    const dir = path.join(home, 'locales');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'nl.po'), 'msgid "a"\nmsgstr "nl"\n');
    fs.writeFileSync(path.join(dir, 'pl.po'), 'msgid "a"\nmsgstr "pl"\n');
    const pattern = path.join(dir, '{lng}.po');
    const all = await runCli(['sync', '--format', 'po', '-f', pattern], home);
    expect(all.code).toBe(0);
    expect(srv.requests).toHaveLength(2);
    const codes = srv.requests.map((request) => JSON.parse(request.body).languageCode);
    expect(codes).toEqual(['nl', 'pl']);
    expect(JSON.parse(srv.requests[0].body).raw).toContain('msgstr "nl"');

    srv.requests.length = 0;
    const filtered = await runCli(['sync', '--format', 'po', '-f', pattern, '-l', 'pl'], home);
    expect(filtered.code).toBe(0);
    expect(srv.requests).toHaveLength(1);
    expect(JSON.parse(srv.requests[0].body).languageCode).toBe('pl');
  });

  it('sync {lng} without --format posts each JSON file under its language', async () => {
    srv = await startServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, locale: {} }));
    });
    writeConfig();
    const dir = path.join(home, 'locales');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'en.json'), JSON.stringify({ hello: 'Hello' }));
    fs.writeFileSync(path.join(dir, 'nl.json'), JSON.stringify({ hello: 'Hoi' }));
    const result = await runCli(['sync', '-f', path.join(dir, '{lng}.json')], home);
    expect(result.code).toBe(0);
    const bodies = srv.requests.map((request) => JSON.parse(request.body));
    expect(bodies.map((body) => body.languageCode)).toEqual(['en', 'nl']);
    expect(bodies[0].data).toEqual({ hello: 'Hello' });
    expect(bodies[0].format).toBeUndefined();
  });

  it('pull {lng} writes every language and omits the language query', async () => {
    srv = await startServer((req, res) => {
      expect(req.url).toContain('format=po');
      expect(req.url).not.toContain('language=');
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          files: [
            {
              filename: 'nl.po',
              language: 'nl',
              encoding: 'utf-8',
              content: 'nl body',
              warnings: [],
            },
            {
              filename: 'pl.po',
              language: 'pl',
              encoding: 'utf-8',
              content: 'pl body',
              warnings: [],
            },
          ],
          locales: { nl: { hello: 'Hoi' }, pl: { hello: 'Czesc' } },
        }),
      );
    });
    writeConfig();
    const pattern = path.join(home, 'locales', '{lng}.po');
    const result = await runCli(['pull', '--format', 'po', '-o', pattern], home);
    expect(result.code).toBe(0);
    expect(fs.readFileSync(path.join(home, 'locales', 'nl.po'), 'utf8')).toBe('nl body');
    expect(fs.readFileSync(path.join(home, 'locales', 'pl.po'), 'utf8')).toBe('pl body');
    expect(result.stdout).toContain('missing plural forms (nl): 0');
    expect(result.stdout).toContain('missing plural forms (pl): 0');
  });

  it('pull {lng} with -l asks the API for that language only', async () => {
    srv = await startServer((req, res) => {
      expect(req.url).toContain('language=nl');
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          files: [
            {
              filename: 'nl.po',
              language: 'nl',
              encoding: 'utf-8',
              content: 'nl only',
              warnings: [],
            },
          ],
          locales: {},
        }),
      );
    });
    writeConfig();
    const pattern = path.join(home, 'out', '{lng}.po');
    const result = await runCli(['pull', '--format', 'po', '-o', pattern, '-l', 'nl'], home);
    expect(result.code).toBe(0);
    expect(fs.readFileSync(path.join(home, 'out', 'nl.po'), 'utf8')).toBe('nl only');
    expect(fs.existsSync(path.join(home, 'out', 'pl.po'))).toBe(false);
  });

  it('refuses {lng} for a format that is one file', async () => {
    srv = await startServer((_req, res) => {
      res.end('{}');
    });
    writeConfig();
    const result = await runCli(
      ['pull', '--format', 'csv', '-o', path.join(home, '{lng}.csv')],
      home,
    );
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('one file for every language');
    expect(srv.requests).toHaveLength(0);
  });
});
