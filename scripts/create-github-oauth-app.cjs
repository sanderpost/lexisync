#!/usr/bin/env node
/**
 * Create a GitHub App (OAuth-capable) via the official App Manifest flow,
 * then print / optionally push GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET to Vercel.
 *
 * Why not classic OAuth App via gh API? GitHub does not expose create-OAuth-App.
 * GitHub Apps use the same /login/oauth/* endpoints for user sign-in.
 *
 * Usage:
 *   node scripts/create-github-oauth-app.mjs
 *   node scripts/create-github-oauth-app.mjs --vercel
 */
const http = require('http');
const { spawn, execSync } = require('child_process');
const { URL } = require('url');

const PORT = Number(process.env.MANIFEST_PORT || 8765);
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(
  /\/$/,
  ''
);
const pushVercel = process.argv.includes('--vercel');

const manifest = {
  // Avoid anything near @lexisync — GitHub treats close names as reserved
  name: `LX Login ${Date.now().toString(36).slice(-4)}`,
  url: APP_URL,
  // Setup redirect after *creating* the app (manifest conversion code lands here)
  redirect_url: `http://127.0.0.1:${PORT}/callback`,
  // User-login OAuth callbacks used by LexiSync
  callback_urls: [
    `${APP_URL}/api/auth/callback/github`,
    'http://localhost:3000/api/auth/callback/github',
  ],
  // Public app — users authorize for identity, no repo access required
  public: true,
  // Account permission key is "emails" (not email_addresses) — invalid keys fail the whole manifest.
  // metadata is the only repo permission required for a pure login app.
  default_permissions: {
    metadata: 'read',
    emails: 'read',
  },
  // Prefer user OAuth without forcing org install for login-only
  request_oauth_on_install: true,
};

const state = Math.random().toString(36).slice(2) + Date.now().toString(36);

function htmlPage(body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>LexiSync GitHub App</title>
  <style>body{font-family:system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem;line-height:1.5}
  code{background:#f4f4f5;padding:.1rem .3rem;border-radius:4px}pre{background:#0f172a;color:#e2e8f0;padding:1rem;border-radius:8px;overflow:auto}
  .ok{color:#059669}.err{color:#dc2626}</style></head><body>${body}</body></html>`;
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  spawn(cmd, [url], { detached: true, stdio: 'ignore' }).unref();
}

async function convertManifest(code) {
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'LexiSync-Manifest',
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Conversion failed ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

function setVercelEnv(clientId, clientSecret) {
  // Production + Preview so login works on aliases
  for (const env of ['production', 'preview']) {
    try {
      execSync(
        `printf '%s' ${JSON.stringify(clientId)} | npx vercel env add GITHUB_CLIENT_ID ${env} --force`,
        { stdio: ['pipe', 'inherit', 'inherit'], cwd: process.cwd() }
      );
    } catch {
      // vercel env add is interactive sometimes — fallback below
    }
    try {
      execSync(
        `printf '%s' ${JSON.stringify(clientSecret)} | npx vercel env add GITHUB_CLIENT_SECRET ${env} --force`,
        { stdio: ['pipe', 'inherit', 'inherit'], cwd: process.cwd() }
      );
    } catch {
      /* handled by printed instructions */
    }
  }
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (u.pathname === '/') {
    // Auto-submit form → GitHub creates the app after user confirms
    const body = `
      <h1>Create LexiSync GitHub App</h1>
      <p>You’ll be sent to GitHub to confirm. After you click <strong>Create GitHub App</strong>,
      credentials return here and we finish setup.</p>
      <form id="f" action="https://github.com/settings/apps/new?state=${state}" method="post">
        <input type="hidden" name="manifest" value='${JSON.stringify(manifest).replace(/'/g, '&#39;')}' />
        <button type="submit" style="font-size:1rem;padding:.6rem 1rem;cursor:pointer">
          Continue to GitHub →
        </button>
      </form>
      <script>setTimeout(()=>document.getElementById('f').submit(),400)</script>`;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(htmlPage(body));
    return;
  }

  if (u.pathname === '/callback') {
    const code = u.searchParams.get('code');
    const gotState = u.searchParams.get('state');
    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/html' });
      res.end(htmlPage(`<p class="err">Missing code. Close and re-run the script.</p>`));
      return;
    }
    if (gotState && gotState !== state) {
      console.warn('state mismatch (GitHub sometimes omits state) — continuing');
    }

    try {
      const app = await convertManifest(code);
      const clientId = app.client_id;
      const clientSecret = app.client_secret;
      const htmlUrl = app.html_url;

      console.log('\n=== GitHub App created ===');
      console.log('Name:          ', app.name);
      console.log('App id:        ', app.id);
      console.log('Client ID:     ', clientId);
      console.log('Client secret: ', clientSecret);
      console.log('Manage:        ', htmlUrl);
      console.log('\nAdd to Vercel / .env.local:');
      console.log(`GITHUB_CLIENT_ID=${clientId}`);
      console.log(`GITHUB_CLIENT_SECRET=${clientSecret}`);

      if (pushVercel) {
        console.log('\nPushing to Vercel env…');
        try {
          // Prefer vercel env add with stdin (non-interactive on recent CLI)
          const run = (name, value, environment) => {
            execSync(`npx vercel env rm ${name} ${environment} -y || true`, {
              stdio: 'inherit',
              shell: true,
            });
            execSync(`printf '%s' ${JSON.stringify(value)} | npx vercel env add ${name} ${environment}`, {
              stdio: 'inherit',
              shell: true,
            });
          };
          for (const environment of ['production', 'preview', 'development']) {
            run('GITHUB_CLIENT_ID', clientId, environment);
            run('GITHUB_CLIENT_SECRET', clientSecret, environment);
          }
          console.log('Vercel env updated. Redeploying production…');
          execSync('npx vercel --prod --yes', { stdio: 'inherit' });
        } catch (e) {
          console.error('Vercel env push failed — set secrets manually:', e.message);
        }
      }

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        htmlPage(`
        <h1 class="ok">GitHub App ready</h1>
        <p><a href="${htmlUrl}" target="_blank">Open app settings</a></p>
        <p>Client ID: <code>${clientId}</code></p>
        <p>Secret is printed in the terminal (not shown here for safety).</p>
        <p>You can close this tab.</p>`)
      );

      setTimeout(() => {
        server.close();
        process.exit(0);
      }, 1500);
    } catch (e) {
      console.error(e);
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end(htmlPage(`<p class="err">${String(e.message || e)}</p>`));
    }
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log(`Manifest helper listening on ${url}`);
  console.log('Opening browser — confirm “Create GitHub App” on GitHub…');
  openBrowser(url);
});
