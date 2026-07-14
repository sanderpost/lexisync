#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const { createConfig } = require('../lib/config-store');
const { resolveApiUrl, rowsToResource, getTranslations } = require('../lib/client');

const config = createConfig();
const program = new Command();

function apiBase() {
  return resolveApiUrl(process.env.LEXISYNC_API_URL || config.get('apiUrl'));
}

program.name('lexisync').description('LexiSync CLI — sync and pull translation files').version('0.1.0');

program
  .command('init')
  .description('Create a new organization and store API keys locally')
  .option('-n, --name <name>', 'Organization name', 'My Org')
  .option('-u, --api-url <url>', 'LexiSync API base URL')
  .action(async (options) => {
    try {
      if (options.apiUrl) config.set('apiUrl', options.apiUrl);
      console.log(`Initializing LexiSync for: ${options.name}...`);

      const response = await axios.post(`${apiBase()}/api/organizations`, { name: options.name });
      const { id, publicApiKey, apiKey } = response.data;

      config.set('apiKey', apiKey);
      config.set('publicApiKey', publicApiKey);
      config.set('organizationId', id);

      console.log('\nSuccess.');
      console.log(`Organization ID: ${id}`);
      console.log(`Public key: ${publicApiKey}`);
      console.log('\nNext: create a project in the dashboard, then:');
      console.log('  lexisync sync -p <projectId> -f ./locales/en.json -l en');
    } catch (err) {
      console.error(`Error: ${err.response?.data?.error || err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('sync')
  .description('Upload a local JSON locale file to LexiSync')
  .option('-f, --file <path>', 'Path to local JSON file', './locales.json')
  .option('-p, --project <id>', 'Project ID (or set in config)')
  .option('-l, --lang <code>', 'Language code', 'en')
  .action(async (options) => {
    const apiKey = config.get('apiKey');
    const projectId = options.project || config.get('projectId');
    if (!apiKey) {
      console.error('Error: Not authenticated. Run lexisync init or paste keys via dashboard.');
      process.exitCode = 1;
      return;
    }
    if (!projectId) {
      console.error('Error: Pass --project <id> or set projectId in config.');
      process.exitCode = 1;
      return;
    }

    try {
      const filePath = path.resolve(options.file);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      console.log(`Syncing ${filePath} → project ${projectId} (${options.lang})...`);

      const response = await axios.post(
        `${apiBase()}/api/sync`,
        { projectId, languageCode: options.lang, data },
        { headers: { 'x-api-key': apiKey } }
      );

      console.log('Sync complete:', response.data);
    } catch (err) {
      console.error(`Error: ${err.response?.data?.error || err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('pull')
  .description('Download translations from LexiSync into a JSON file')
  .option('-p, --project <id>', 'Project ID')
  .option('-n, --namespace <name>', 'Namespace', 'default')
  .option('-l, --lang <code>', 'Language code', 'en')
  .option('-o, --out <path>', 'Output file', './locales.json')
  .action(async (options) => {
    const projectId = options.project || config.get('projectId');
    if (!projectId) {
      console.error('Error: Pass --project <id> or set projectId in config.');
      process.exitCode = 1;
      return;
    }
    try {
      const rows = await getTranslations({
        apiUrl: apiBase(),
        projectId,
        namespace: options.namespace,
        language: options.lang,
      });
      const resource = rowsToResource(rows);
      const outPath = path.resolve(options.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(resource, null, 2) + '\n');
      console.log(`Wrote ${Object.keys(resource).length} keys → ${outPath}`);
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exitCode = 1;
    }
  });

program.parse(process.argv);