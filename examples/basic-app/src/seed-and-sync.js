'use strict';

/**
 * Seeds a tiny locale file and pushes it with the LexiSync CLI (via npx/local bin).
 * Requires LEXISYNC_PROJECT_ID + LEXISYNC_API_KEY in .env
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const projectId = process.env.LEXISYNC_PROJECT_ID;
const apiKey = process.env.LEXISYNC_API_KEY;
const apiUrl = process.env.LEXISYNC_API_URL || 'https://lexisync-six.vercel.app';
const lang = process.env.LEXISYNC_LANG || 'en';

if (!projectId || !apiKey) {
  console.error('Set LEXISYNC_PROJECT_ID and LEXISYNC_API_KEY in .env first.');
  process.exit(1);
}

const localesDir = path.join(__dirname, '..', 'locales');
const file = path.join(localesDir, `${lang}.json`);
fs.mkdirSync(localesDir, { recursive: true });

const payload = {
  common: {
    title: 'LexiSync example',
    greeting: 'Hello from LexiSync',
    cta: 'Get started',
  },
};
fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
console.log('Wrote', file);

// Write CLI config so `lexisync sync` has the secret key
const os = require('os');
const cfgDir = path.join(os.homedir(), '.lexisync');
fs.mkdirSync(cfgDir, { recursive: true });
const cfgPath = path.join(cfgDir, 'config.json');
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
} catch {
  /* empty */
}
cfg.apiKey = apiKey;
cfg.apiUrl = apiUrl;
cfg.projectId = projectId;
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

const bin = path.join(__dirname, '..', '..', '..', 'packages', 'lexisync', 'bin', 'lexisync.js');
const r = spawnSync(
  process.execPath,
  [bin, 'sync', '-p', projectId, '-f', file, '-l', lang],
  {
    env: { ...process.env, LEXISYNC_API_URL: apiUrl },
    encoding: 'utf8',
    stdio: 'inherit',
  }
);

process.exit(r.status ?? 1);