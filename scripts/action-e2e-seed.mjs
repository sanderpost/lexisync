#!/usr/bin/env node
// Seed a throwaway project and API key against a running LexiSync instance.
// The API key is masked and written to GITHUB_ENV. It is not printed.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function cookieHeader(existing, setCookies) {
  const jar = new Map();
  for (const part of String(existing || '').split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  for (const line of setCookies || []) {
    const pair = String(line).split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

export function setCookiesOf(headers) {
  if (headers && typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers && typeof headers.get === 'function' ? headers.get('set-cookie') : '';
  return single ? [single] : [];
}

export function projectIdFrom(body) {
  const id = body?.id || body?.data?.id || '';
  return typeof id === 'string' ? id : '';
}

export function apiKeyFrom(body) {
  const key = body?.key || body?.apiKey || '';
  return typeof key === 'string' ? key : '';
}

/** A short failure line. Never includes a response body that could hold a key. */
export function safeFailure(status, body) {
  const parts = [];
  for (const field of [body?.code, body?.error]) {
    if (typeof field !== 'string' || !field || field.includes('sk_') || field.length > 120)
      continue;
    parts.push(field);
  }
  return `HTTP ${status}${parts.length ? ` (${parts.join(': ')})` : ''}`;
}

export function rememberKey(key, env) {
  if (env.GITHUB_ACTIONS === 'true') process.stdout.write(`::add-mask::${key}\n`);
  if (env.GITHUB_ENV) {
    fs.appendFileSync(env.GITHUB_ENV, `LEXISYNC_API_KEY<<LXEOF\n${key}\nLXEOF\n`);
  }
  if (env.GITHUB_OUTPUT && env.LEXISYNC_E2E_PROJECT) {
    const id = String(env.LEXISYNC_E2E_PROJECT);
    if (!/^[\w-]+$/.test(id)) throw new Error('project id has unsupported characters');
    fs.appendFileSync(env.GITHUB_OUTPUT, `project-id=${id}\n`);
  }
}

async function post(base, pathname, { cookie, json, apiKey }) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (apiKey) headers['x-api-key'] = apiKey;
  const res = await fetch(`${base}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(json),
  });
  const text = await res.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = {};
    }
  }
  return {
    status: res.status,
    body,
    cookie: cookieHeader(cookie, setCookiesOf(res.headers)),
  };
}

export async function seedInstance(base, env = process.env) {
  const password = randomBytes(18).toString('base64url');
  const registered = await post(base, '/api/auth/local/register', {
    json: { email: 'action-e2e@lexisync.test', password, name: 'Action e2e' },
  });
  let session = registered;
  if (registered.status !== 200 && env.UPLOAD_CHECK_EMAIL && env.UPLOAD_CHECK_PASSWORD) {
    // scripts/upload-limit-check.mjs ran first and registered the first admin with these credentials.
    session = await post(base, '/api/auth/local/login', {
      json: { email: env.UPLOAD_CHECK_EMAIL, password: env.UPLOAD_CHECK_PASSWORD },
    });
    if (session.status !== 200)
      throw new Error(`login ${safeFailure(session.status, session.body)}`);
  } else if (registered.status !== 200) {
    throw new Error(`register ${safeFailure(registered.status, registered.body)}`);
  }
  if (!session.cookie.includes('lexisync_session='))
    throw new Error('register returned no session');

  const created = await post(base, '/api/org/keys', {
    cookie: session.cookie,
    json: {
      name: 'action-e2e',
      scopes: ['read', 'source:write', 'translation:write', 'publish'],
    },
  });
  const apiKey = apiKeyFrom(created.body);
  if (created.status !== 200 || !/^sk_[0-9a-f]{32}$/.test(apiKey)) {
    throw new Error(`api key ${safeFailure(created.status, created.body)}`);
  }

  const project = await post(base, '/api/v1/projects', {
    apiKey,
    json: { name: 'Action e2e', referenceLng: 'en', languages: ['nl'] },
  });
  const projectId = projectIdFrom(project.body);
  if (![200, 201].includes(project.status) || !projectId) {
    throw new Error(`project ${safeFailure(project.status, project.body)}`);
  }
  rememberKey(apiKey, { ...env, LEXISYNC_E2E_PROJECT: projectId });
  process.stdout.write(`Seeded project ${projectId}\n`);
  return { projectId };
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (invokedDirectly()) {
  const base = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  seedInstance(base).catch((error) => {
    const message = error instanceof Error ? error.message : 'seed failed';
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
