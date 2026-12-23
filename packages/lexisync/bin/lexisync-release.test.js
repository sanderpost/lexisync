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
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({
        method: req.method,
        url: req.url,
        body: body ? JSON.parse(body) : null,
        key: req.headers['x-api-key'],
      });
      const { status, json } = handler(req);
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(json));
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

describe('lexisync release (SR-02)', () => {
  let home;
  let dir;
  let srv;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-release-home-'));
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-release-files-'));
  });

  afterEach(async () => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    if (srv) await new Promise((r) => srv.server.close(r));
    srv = undefined;
  });

  async function configure(handler) {
    srv = await startServer(handler);
    fs.mkdirSync(path.join(home, '.lexisync'));
    fs.writeFileSync(
      path.join(home, '.lexisync', 'config.json'),
      JSON.stringify({ apiUrl: srv.url, apiKey: 'sk_test', projectId: 'proj1' }),
    );
  }

  const release = (name, status = 'open', extra = {}) => ({
    id: 'r_' + name,
    name,
    status,
    keyCount: 2,
    pinCount: 0,
    createdAt: '2026-12-23T20:00:00.000Z',
    ...extra,
  });

  it('create posts name, --from, freezePrevious=false and keys from a locale file', async () => {
    await configure(() => ({
      status: 201,
      json: {
        created: true,
        release: release('2.0.0'),
        keys: { added: 2, missing: [{ namespace: 'common', identifier: 'x' }] },
        frozenPrevious: { name: '1.0.0', pinCount: 4, pinSource: 'manifest' },
      },
    }));
    fs.writeFileSync(
      path.join(dir, 'en.json'),
      JSON.stringify({ greeting: { hello: 'Hello', bye: 'Bye' }, ok: 'OK', list: ['a'] }),
    );
    const r = await runCli(
      [
        'release',
        'create',
        '2.0.0',
        '--from',
        '1.0.0',
        '--no-freeze-previous',
        '--keys-from',
        path.join(dir, 'en.json'),
      ],
      home,
    );
    expect(r.code).toBe(0);
    expect(srv.requests).toHaveLength(1);
    expect(srv.requests[0]).toMatchObject({
      method: 'POST',
      url: '/api/v1/projects/proj1/releases',
      key: 'sk_test',
    });
    expect(srv.requests[0].body).toEqual({
      name: '2.0.0',
      createdBy: 'cli',
      basedOn: '1.0.0',
      freezePrevious: false,
      keys: [
        { namespace: 'common', identifier: 'greeting.hello' },
        { namespace: 'common', identifier: 'greeting.bye' },
        { namespace: 'common', identifier: 'ok' },
        { namespace: 'common', identifier: 'list.0' },
      ],
    });
    expect(r.stdout).toContain('Created release 2.0.0 (open), 2 keys');
    expect(r.stdout).toContain('Froze previous release 1.0.0 (4 pins from manifest)');
    expect(r.stderr).toContain('1 key(s) not found');
  });

  it('create reads a directory of <namespace>.json files and supports --json', async () => {
    await configure(() => ({
      status: 200,
      json: { created: false, release: release('next'), frozenPrevious: null },
    }));
    const loc = path.join(dir, 'locales');
    fs.mkdirSync(loc);
    fs.writeFileSync(path.join(loc, 'errors.json'), JSON.stringify({ notFound: 'x' }));
    fs.writeFileSync(path.join(loc, 'common.json'), JSON.stringify({ save: 'Save' }));
    fs.writeFileSync(
      path.join(loc, 'refs.json'),
      JSON.stringify([{ namespace: 'admin', identifier: 'users' }, 'plain']),
    );
    fs.writeFileSync(path.join(loc, 'notes.txt'), 'ignored');
    fs.mkdirSync(path.join(loc, 'sub.json'));
    const r = await runCli(
      ['release', 'create', 'next', '--keys-from', loc, '--json', '-p', 'other'],
      home,
    );
    expect(r.code).toBe(0);
    expect(srv.requests[0].url).toBe('/api/v1/projects/other/releases');
    expect(srv.requests[0].body).toEqual({
      name: 'next',
      createdBy: 'cli',
      keys: [
        { namespace: 'common', identifier: 'save' },
        { namespace: 'errors', identifier: 'notFound' },
        { namespace: 'admin', identifier: 'users' },
        { namespace: 'refs', identifier: 'plain' },
      ],
    });
    expect(JSON.parse(r.stdout).created).toBe(false);
  });

  it('create reports API errors and missing --keys-from paths', async () => {
    await configure(() => ({
      status: 400,
      json: { error: { code: 'validation_error', message: 'Release name "latest" is reserved' } },
    }));
    let r = await runCli(['release', 'create', 'latest'], home);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('reserved (validation_error)');
    r = await runCli(
      ['release', 'create', 'x', '--keys-from', path.join(dir, 'missing.json')],
      home,
    );
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('does not exist');
  });

  it('list prints releases or JSON', async () => {
    await configure(() => ({
      status: 200,
      json: { releases: [release('2.0.0', 'open'), release('1.0.0', 'frozen', { pinCount: 3 })] },
    }));
    let r = await runCli(['release', 'list'], home);
    expect(r.code).toBe(0);
    expect(srv.requests[0]).toMatchObject({
      method: 'GET',
      url: '/api/v1/projects/proj1/releases',
    });
    expect(r.stdout).toMatch(/1\.0\.0\s+frozen\s+keys\s+2\s+pins\s+3/);
    r = await runCli(['release', 'list', '--json'], home);
    expect(JSON.parse(r.stdout).releases).toHaveLength(2);
  });

  it('list handles an empty project and errors', async () => {
    let fail = false;
    await configure(() =>
      fail
        ? { status: 404, json: { error: 'Project not found' } }
        : { status: 200, json: { releases: [] } },
    );
    let r = await runCli(['release', 'list'], home);
    expect(r.stdout).toContain('No source releases.');
    fail = true;
    r = await runCli(['release', 'list'], home);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Project not found');
  });

  it('freeze posts to the freeze endpoint (URL-encoding the name)', async () => {
    await configure(() => ({
      status: 200,
      json: {
        changed: true,
        pinSource: 'working_copy',
        release: release('v1+b', 'frozen', { pinCount: 5 }),
      },
    }));
    let r = await runCli(['release', 'freeze', 'v1+b'], home);
    expect(r.code).toBe(0);
    expect(srv.requests[0]).toMatchObject({
      method: 'POST',
      url: '/api/v1/projects/proj1/releases/v1%2Bb/freeze',
    });
    expect(r.stdout).toContain('Froze release v1+b (5 pins from working_copy)');
    r = await runCli(['release', 'freeze', 'v1+b', '--json'], home);
    expect(JSON.parse(r.stdout).changed).toBe(true);
  });

  it('freeze says when already frozen and reports errors', async () => {
    let fail = false;
    await configure(() =>
      fail
        ? {
            status: 409,
            json: { error: { code: 'release_archived', message: 'Release "old" is archived' } },
          }
        : {
            status: 200,
            json: { changed: false, pinSource: null, release: release('1.0.0', 'frozen') },
          },
    );
    let r = await runCli(['release', 'freeze', '1.0.0'], home);
    expect(r.stdout).toContain('Release 1.0.0 is already frozen');
    fail = true;
    r = await runCli(['release', 'freeze', 'old'], home);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('archived (release_archived)');
  });
});
