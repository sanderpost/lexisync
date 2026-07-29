#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const { createConfig } = require('../lib/config-store');
const {
  resolveApiUrl,
  getTranslations,
  publishVersion,
  listVersions,
  cdnUrl,
} = require('../lib/client');

const config = createConfig();
const program = new Command();

function apiBase() {
  return resolveApiUrl(process.env.LEXISYNC_API_URL || config.get('apiUrl'));
}

program
  .name('lexisync')
  .description('LexiSync CLI — sync, pull, publish versioned catalogs (Locize-style)')
  .version('0.2.0');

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
      console.log('  lexisync publish -p <projectId> -v production');
    } catch (err) {
      console.error(`Error: ${err.response?.data?.error || err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('sync')
  .description('Upload a local JSON locale file to the working copy (latest)')
  .option('-f, --file <path>', 'Path to local JSON file', './locales.json')
  .option('-p, --project <id>', 'Project ID (or set in config)')
  .option('-l, --lang <code>', 'Language code', 'en')
  .action(async (options) => {
    const apiKey = config.get('apiKey');
    const projectId = options.project || config.get('projectId');
    if (!apiKey) {
      console.error(
        'Error: Not authenticated. Run lexisync init or set apiKey in ~/.lexisync/config.json',
      );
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
      console.log(`Syncing ${filePath} → project ${projectId} (${options.lang}) [latest]...`);

      const response = await axios.post(
        `${apiBase()}/api/sync`,
        { projectId, languageCode: options.lang, data },
        { headers: { 'x-api-key': apiKey } },
      );

      console.log('Sync complete:', response.data);
    } catch (err) {
      console.error(`Error: ${err.response?.data?.error || err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('pull')
  .description('Download a catalog namespace (working copy or published version)')
  .option('-p, --project <id>', 'Project ID')
  .option('-n, --namespace <name>', 'Namespace', 'common')
  .option('-l, --lang <code>', 'Language code', 'en')
  .option('-v, --version <name>', 'Catalog version (latest | production | 1.0.0)', 'latest')
  .option('-o, --out <path>', 'Output file', './locales.json')
  .action(async (options) => {
    const projectId = options.project || config.get('projectId');
    if (!projectId) {
      console.error('Error: Pass --project <id> or set projectId in config.');
      process.exitCode = 1;
      return;
    }
    try {
      const resource = await getTranslations({
        apiUrl: apiBase(),
        projectId,
        namespace: options.namespace,
        language: options.lang,
        version: options.version,
      });
      const outPath = path.resolve(options.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(resource, null, 2) + '\n');
      console.log(`Wrote ${Object.keys(resource).length} keys → ${outPath} (v=${options.version})`);
      console.log(
        'CDN URL:',
        cdnUrl({
          apiUrl: apiBase(),
          projectId,
          version: options.version,
          language: options.lang,
          namespace: options.namespace,
        }),
      );
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('publish')
  .description('Freeze working copy into a named version (CDN-ready catalog)')
  .option('-p, --project <id>', 'Project ID')
  .option('-v, --version <name>', 'Version name (e.g. production, staging, 1.2.0)', 'production')
  .action(async (options) => {
    const apiKey = config.get('apiKey');
    const projectId = options.project || config.get('projectId');
    if (!apiKey || !projectId) {
      console.error('Error: Need apiKey + projectId (init / config / flags).');
      process.exitCode = 1;
      return;
    }
    try {
      const result = await publishVersion({
        apiUrl: apiBase(),
        apiKey,
        projectId,
        version: options.version,
      });
      console.log('Published:', result);
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('versions')
  .description('List published catalog versions for a project')
  .option('-p, --project <id>', 'Project ID')
  .action(async (options) => {
    const projectId = options.project || config.get('projectId');
    if (!projectId) {
      console.error('Error: Pass --project <id>');
      process.exitCode = 1;
      return;
    }
    try {
      const list = await listVersions({ apiUrl: apiBase(), projectId });
      console.log(JSON.stringify(list, null, 2));
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exitCode = 1;
    }
  });


program
  .command('config')
  .description('Manage local CLI configuration (~/.lexisync/config.json)')
  .argument('<key>', 'Configuration key (e.g. reference-language)')
  .argument('[value]', 'Value to set; omit to read')
  .action((key, value) => {
    // Normalize kebab aliases → camelCase storage keys.
    const map = {
      'reference-language': 'referenceLanguage',
      'source-language': 'referenceLanguage', // deprecated alias
      'project-id': 'projectId',
      'api-key': 'apiKey',
      'api-url': 'apiUrl',
    };
    const storeKey = map[key] || key;
    if (value === undefined) {
      const cur = config.get(storeKey);
      if (cur === undefined || cur === null) {
        console.log(`${key} (unset)`);
      } else {
        console.log(`${key} = ${cur}`);
      }
    } else {
      config.set(storeKey, value);
      // Keep deprecated sourceLanguage mirrored when setting reference.
      if (storeKey === 'referenceLanguage') {
        config.set('sourceLanguage', value);
      }
      console.log(`${key} = ${value}`);
    }
  });

program
  .command('project')
  .description('Create a new project under the current organization')
  .option('-n, --name <name>', 'Project name (required)', '')
  .option(
    '-r, --reference-language <lng>',
    'Reference language (Locize-style; where defaultValues / saveMissing land)',
    'en',
  )
  .option(
    '-s, --source-language <lng>',
    'Deprecated alias of --reference-language',
    '',
  )
  .option('-l, --languages <codes>', 'Comma-separated extra languages to enable')
  .action(async (options) => {
    const apiKey = config.get('apiKey');
    if (!apiKey) {
      console.error("Error: Not authenticated. Run 'lexisync init' first.");
      process.exitCode = 1;
      return;
    }
    if (!options.name.trim()) {
      console.error('Error: --name <name> is required.');
      process.exitCode = 1;
      return;
    }
    const isRealLang = (c) => /^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})?$/i.test(String(c || '').trim());
    const refRaw = options.referenceLanguage || options.sourceLanguage || 'en';
    if (!isRealLang(refRaw)) {
      console.error(
        'Error: --reference-language must be a valid BCP-47 tag (e.g. en, nl, en-US).',
      );
      process.exitCode = 1;
      return;
    }
    const referenceLng = String(refRaw).toLowerCase();
    const extraLangs = (options.languages || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    try {
      const body = {
        name: options.name.trim(),
        referenceLng,
        languages: extraLangs,
      };
      const response = await axios.post(`${apiBase()}/api/v1/projects`, body, {
        headers: { 'x-api-key': apiKey },
      });
      const p = response.data?.data || response.data;
      console.log('Project created:');
      console.log(`  id              ${p.id}`);
      console.log(`  name            ${p.name}`);
      console.log(`  referenceLng    ${p.referenceLng}`);
      console.log(`  languages       ${(p.languages || []).join(', ')}`);
      console.log('');
      console.log('Now: lexisync config set reference-language ' + p.referenceLng);
      console.log('     lexisync config set project-id ' + p.id);
      config.set('referenceLanguage', p.referenceLng);
      // Keep deprecated key mirrored for older scripts.
      config.set('sourceLanguage', p.referenceLng);
      config.set('projectId', p.id);
    } catch (err) {
      console.error('Error:', err.response?.data?.error || err.message);
      process.exitCode = 1;
    }
  });

program.parse(process.argv);
