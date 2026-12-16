#!/usr/bin/env node
// P2-09: sign in through a real Keycloak (authorization code + PKCE).
// The client secret and the user password are never printed.

import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function createJar() {
  const cookies = new Map();
  return {
    absorb(headers) {
      const lines =
        headers && typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
      for (const line of lines) {
        const pair = String(line).split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    },
    header() {
      return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    },
  };
}

export function decodeHtml(value) {
  // Decode &amp; last so "&amp;lt;" stays "&lt;" and is not turned into "<".
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function pageTitle(html) {
  const match = String(html).match(/<title>([^<]{0,120})<\/title>/i);
  return match ? decodeHtml(match[1]).trim() : '';
}

/** The first login form on a Keycloak page, with hidden fields kept. */
export function parseForm(html, pageUrl) {
  const form = String(html).match(/<form\b[^>]*>/i);
  if (!form) return null;
  const actionAttr = form[0].match(/\baction="([^"]*)"/i);
  if (!actionAttr) return null;
  const action = new URL(decodeHtml(actionAttr[1]), pageUrl).toString();
  const fields = {};
  const inputRe = /<input\b[^>]*>/gi;
  let input;
  while ((input = inputRe.exec(html))) {
    const tag = input[0];
    const name = tag.match(/\bname="([^"]*)"/i);
    if (!name) continue;
    const value = tag.match(/\bvalue="([^"]*)"/i);
    fields[decodeHtml(name[1])] = value ? decodeHtml(value[1]) : '';
  }
  return { action, fields };
}

/** Replace every secret with a fixed marker. Used before anything is printed. */
export function redact(text, secrets) {
  let out = String(text);
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join('[redacted]');
  }
  return out;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

function timedFetch(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
}

async function waitFor(url, tries = 12) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await timedFetch(url, { redirect: 'manual' });
      await res.arrayBuffer().catch(() => {});
      if (res.status < 500) return;
    } catch {
      // Keycloak or the app is not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error('timed out waiting for the service');
}

async function request(url, { method, headers, body, jar }) {
  const res = await timedFetch(url, {
    method,
    headers: { ...(headers || {}), cookie: jar.header() },
    body,
    redirect: 'manual',
  });
  jar.absorb(res.headers);
  return res;
}

async function follow(url, options, max = 12) {
  let current = url;
  let method = options.method || 'GET';
  let body = options.body;
  const headers = options.headers || {};
  for (let i = 0; i < max; i++) {
    const res = await request(current, { method, headers, body, jar: options.jar });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.arrayBuffer().catch(() => {});
      current = new URL(location, current).toString();
      method = 'GET';
      body = undefined;
      continue;
    }
    const text = await res.text();
    if (text.length > 1_000_000) throw new Error('response too large');
    return { url: current, status: res.status, text };
  }
  throw new Error('too many redirects');
}

async function adminToken(keycloak, username, password) {
  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: 'admin-cli',
    username,
    password,
  });
  const res = await timedFetch(`${keycloak}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
  });
  if (!res.ok) throw new Error(`keycloak admin login failed (${res.status})`);
  const data = await res.json();
  if (!data || typeof data.access_token !== 'string' || !data.access_token) {
    throw new Error('keycloak admin login failed');
  }
  return data.access_token;
}

async function adminCall(keycloak, token, method, pathname, json) {
  const res = await timedFetch(`${keycloak}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      ...(json ? { 'content-type': 'application/json' } : {}),
    },
    body: json ? JSON.stringify(json) : undefined,
  });
  const location = res.headers.get('location') || '';
  if (!res.ok && res.status !== 409) {
    throw new Error(`keycloak admin ${method} ${pathname} failed (${res.status})`);
  }
  await res.arrayBuffer().catch(() => {});
  return location;
}

async function createUser(keycloak, token, user) {
  const location = await adminCall(keycloak, token, 'POST', '/admin/realms/lexisync/users', user);
  const id = location.split('/').filter(Boolean).pop();
  if (!id) throw new Error('keycloak did not return a user id');
  await adminCall(keycloak, token, 'PUT', `/admin/realms/lexisync/users/${id}`, {
    ...user,
    requiredActions: [],
  });
}

async function configureRealm(keycloak, adminUser, adminPassword, clientSecret, userPassword) {
  const token = await adminToken(keycloak, adminUser, adminPassword);
  await adminCall(keycloak, token, 'POST', '/admin/realms', {
    realm: 'lexisync',
    enabled: true,
    sslRequired: 'none',
    verifyEmail: false,
  });
  await adminCall(
    keycloak,
    token,
    'PUT',
    '/admin/realms/lexisync/authentication/required-actions/VERIFY_EMAIL',
    {
      alias: 'VERIFY_EMAIL',
      name: 'Verify Email',
      providerId: 'VERIFY_EMAIL',
      enabled: false,
      defaultAction: false,
    },
  );
  await adminCall(keycloak, token, 'POST', '/admin/realms/lexisync/clients', {
    clientId: 'lexisync',
    enabled: true,
    protocol: 'openid-connect',
    publicClient: false,
    secret: clientSecret,
    standardFlowEnabled: true,
    directAccessGrantsEnabled: false,
    redirectUris: ['http://127.0.0.1:3000/api/auth/callback/oidc'],
    webOrigins: ['http://127.0.0.1:3000'],
    attributes: { 'pkce.code.challenge.method': 'S256' },
  });
  const credential = [{ type: 'password', value: userPassword, temporary: false }];
  await createUser(keycloak, token, {
    username: 'ada',
    email: 'ada@oidc.example.test',
    enabled: true,
    emailVerified: true,
    firstName: 'Ada',
    lastName: 'Lovelace',
    requiredActions: [],
    credentials: credential,
  });
  await createUser(keycloak, token, {
    username: 'unverified',
    email: 'unverified@oidc.example.test',
    enabled: true,
    emailVerified: false,
    firstName: 'Una',
    lastName: 'Example',
    requiredActions: [],
    credentials: credential,
  });
}

function startApp(env) {
  const child = spawn('npx', ['next', 'start', '-p', '3000', '-H', '127.0.0.1'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let logs = '';
  const append = (chunk) => {
    logs += chunk.toString();
    if (logs.length > 200_000) logs = logs.slice(-100_000);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  return {
    child,
    logs: () => logs,
  };
}

async function signIn(appUrl, username, password) {
  const jar = createJar();
  const started = await follow(`${appUrl}/api/auth/oidc?returnTo=/dashboard`, { jar });
  const form = parseForm(started.text, started.url);
  if (!form || !('username' in form.fields || 'password' in form.fields)) {
    throw new Error(
      `keycloak login form was not shown (${started.status} ${pageTitle(started.text)})`,
    );
  }
  const body = new URLSearchParams(form.fields);
  body.set('username', username);
  body.set('password', password);
  const done = await follow(form.action, {
    jar,
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  return { jar, finalUrl: done.url };
}

async function me(appUrl, jar) {
  const res = await request(`${appUrl}/api/auth/me`, { method: 'GET', jar });
  const text = await res.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = {};
  }
  return { status: res.status, email: body?.user?.email || '' };
}

async function main() {
  const keycloak = (process.env.KEYCLOAK_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
  const appUrl = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  const clientSecret = randomBytes(24).toString('hex');
  const userPassword = randomBytes(18).toString('hex');
  const secrets = [clientSecret, userPassword, process.env.KEYCLOAK_ADMIN_PASSWORD || 'admin'];
  const stopApp = () => {
    const child = app?.child;
    if (!child) return;
    child.stdout?.destroy();
    child.stderr?.destroy();
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  };
  const fail = (error) => {
    const message = error instanceof Error ? error.message : 'oidc e2e failed';
    process.stderr.write(`${redact(message, secrets)}\n`);
    stopApp();
    process.exit(1);
  };

  let app;
  const deadline = setTimeout(() => {
    process.stderr.write('oidc keycloak: stopped after 3 minutes\n');
    if (app?.child && !app.child.killed) app.child.kill('SIGKILL');
    process.exit(1);
  }, 180_000);
  try {
    process.stderr.write('oidc keycloak: waiting for Keycloak\n');
    await waitFor(`${keycloak}/realms/master`);
    await configureRealm(
      keycloak,
      process.env.KEYCLOAK_ADMIN_USER || 'admin',
      process.env.KEYCLOAK_ADMIN_PASSWORD || 'admin',
      clientSecret,
      userPassword,
    );

    const discovery = await timedFetch(
      `${keycloak}/realms/lexisync/.well-known/openid-configuration`,
    );
    if (!discovery.ok) throw new Error(`discovery failed (${discovery.status})`);
    const doc = await discovery.json();
    const issuer = typeof doc.issuer === 'string' ? doc.issuer.replace(/\/+$/, '') : '';
    if (!issuer.endsWith('/realms/lexisync')) {
      throw new Error('discovery issuer is not the lexisync realm');
    }

    app = startApp({
      ...process.env,
      APP_URL: appUrl,
      NEXT_PUBLIC_APP_URL: appUrl,
      OIDC_ISSUER: issuer,
      OIDC_CLIENT_ID: 'lexisync',
      OIDC_CLIENT_SECRET: clientSecret,
      OIDC_DISPLAY_NAME: 'Keycloak',
      OIDC_SCOPES: 'openid email profile',
      LOCAL_AUTH: 'true',
    });
    process.stderr.write('oidc keycloak: waiting for the app\n');
    await waitFor(`${appUrl}/api/health`);

    const bad = await follow(`${appUrl}/api/auth/callback/oidc?code=nope&state=nope`, {
      jar: createJar(),
    });
    const badUrl = new URL(bad.url);
    if (badUrl.pathname !== '/login' || badUrl.searchParams.get('error') !== 'invalid_state') {
      throw new Error(`expected invalid_state, landed on ${badUrl.pathname}`);
    }

    const unverified = await signIn(appUrl, 'unverified', userPassword);
    const unverifiedUrl = new URL(unverified.finalUrl);
    if (unverifiedUrl.searchParams.get('error') !== 'email_not_verified') {
      throw new Error(`expected email_not_verified, landed on ${unverifiedUrl.pathname}`);
    }
    const unverifiedMe = await me(appUrl, unverified.jar);
    if (unverifiedMe.status !== 401) throw new Error('unverified email opened a session');

    const verified = await signIn(appUrl, 'ada', userPassword);
    const verifiedUrl = new URL(verified.finalUrl);
    if (verifiedUrl.searchParams.get('error')) {
      throw new Error(`verified login failed (${verifiedUrl.searchParams.get('error')})`);
    }
    const session = await me(appUrl, verified.jar);
    if (session.status !== 200 || session.email !== 'ada@oidc.example.test') {
      throw new Error(`verified login did not open a session (${session.status})`);
    }
    if (app.logs().includes(clientSecret) || app.logs().includes(userPassword)) {
      throw new Error('the app log contains a secret');
    }
    process.stderr.write(`oidc keycloak: verified login ok (${verifiedUrl.pathname})\n`);
    clearTimeout(deadline);
    stopApp();
    process.exit(0);
  } catch (error) {
    if (app) process.stderr.write(`${redact(app.logs().slice(-1500), secrets)}\n`);
    fail(error);
  }
}

if (invokedDirectly()) {
  main();
}
