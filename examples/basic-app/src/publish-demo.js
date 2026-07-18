'use strict';

require('dotenv').config();
const { spawnSync } = require('child_process');
const path = require('path');

const projectId = process.env.LEXISYNC_PROJECT_ID;
const apiKey = process.env.LEXISYNC_API_KEY;
const apiUrl = process.env.LEXISYNC_API_URL || 'https://lexisync-six.vercel.app';
const version = process.env.LEXISYNC_PUBLISH_VERSION || 'production';

if (!projectId || !apiKey) {
  console.error('Set LEXISYNC_PROJECT_ID and LEXISYNC_API_KEY');
  process.exit(1);
}

const bin = path.join(__dirname, '..', '..', '..', 'packages', 'lexisync', 'bin', 'lexisync.js');
const r = spawnSync(process.execPath, [bin, 'publish', '-p', projectId, '-v', version], {
  env: { ...process.env, LEXISYNC_API_URL: apiUrl },
  encoding: 'utf8',
  stdio: 'inherit',
});
process.exit(r.status ?? 1);