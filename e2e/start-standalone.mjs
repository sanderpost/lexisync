#!/usr/bin/env node
// Starts the production build (Next standalone output) for the e2e suite behind
// a local HTTPS proxy. HTTPS matters: in production the session cookie is
// `Secure`, and WebKit does not store Secure cookies sent over plain http.
// `next build` writes .next/standalone/server.js; the static assets must sit
// next to it, as in the Docker image.
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import https from 'node:https';
import http from 'node:http';

const root = path.resolve(import.meta.dirname, '..');
const standalone = path.join(root, '.next', 'standalone');
if (!existsSync(path.join(standalone, 'server.js'))) {
  console.error('No production build found. Run `npm run build` first.');
  process.exit(1);
}
cpSync(path.join(root, '.next', 'static'), path.join(standalone, '.next', 'static'), {
  recursive: true,
});
if (existsSync(path.join(root, 'public'))) {
  cpSync(path.join(root, 'public'), path.join(standalone, 'public'), { recursive: true });
}

const httpsPort = Number(process.env.E2E_PORT || 3100);
const httpPort = Number(process.env.E2E_INTERNAL_PORT || httpsPort + 1);

// Throwaway self-signed certificate for localhost, generated per run.
const certDir = mkdtempSync(path.join(tmpdir(), 'lexisync-e2e-tls-'));
const key = path.join(certDir, 'key.pem');
const cert = path.join(certDir, 'cert.pem');
const openssl = spawnSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    cert,
    '-days',
    '2',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ],
  { stdio: 'ignore' },
);
if (openssl.status !== 0) {
  console.error('openssl failed to create the e2e certificate');
  process.exit(1);
}

const app = spawn(process.execPath, ['server.js'], {
  cwd: standalone,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    LOCAL_AUTH: process.env.LOCAL_AUTH || 'true',
    PORT: String(httpPort),
    HOSTNAME: '127.0.0.1',
  },
});

const proxy = https.createServer(
  { key: readFileSync(key), cert: readFileSync(cert) },
  (req, res) => {
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: httpPort,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, 'x-forwarded-proto': 'https' },
      },
      (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.statusCode = 502;
      res.end();
    });
    req.pipe(upstream);
  },
);
proxy.listen(httpsPort, '127.0.0.1');

app.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    proxy.close();
    app.kill(sig);
  });
}
