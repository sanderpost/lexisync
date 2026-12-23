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
  downloadCatalog,
} = require('../lib/client');
const { reportMissingPlurals } = require('../lib/plurals');

const config = createConfig();
const program = new Command();

function apiBase() {
  const url = process.env.LEXISYNC_API_URL || config.get('apiUrl');
  if (!url) {
    throw new Error(
      'No LexiSync server configured. Run `lexisync config api-url https://your-instance` ' +
        'or set LEXISYNC_API_URL.',
    );
  }
  return resolveApiUrl(url);
}

/** csv, xlsx and xcstrings are one file for every language. */
const ONE_FILE_FORMATS = new Set(['csv', 'xlsx', 'xcstrings']);

function optionPassed(flags) {
  return process.argv.some(
    (arg) => flags.includes(arg) || flags.some((flag) => arg.startsWith(`${flag}=`)),
  );
}

function patternFiles(pattern) {
  if (pattern.split('{lng}').length !== 2) {
    return { error: 'The path pattern must contain {lng} once.' };
  }
  const absolute = path.resolve(pattern);
  const parts = absolute.split(path.sep);
  const index = parts.findIndex((part) => part.includes('{lng}'));
  const [prefix, suffix] = parts[index].split('{lng}');
  const directory = parts.slice(0, index).join(path.sep) || path.sep;
  const rest = parts.slice(index + 1);
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return { files: [] };
  const files = [];
  for (const name of fs.readdirSync(directory)) {
    if (!name.startsWith(prefix) || (suffix && !name.endsWith(suffix))) continue;
    const language = suffix
      ? name.slice(prefix.length, name.length - suffix.length)
      : name.slice(prefix.length);
    if (!language || language === '.' || language === '..' || /[\\/]/.test(language)) continue;
    const filePath = path.join(directory, name, ...rest);
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    files.push({ language, filePath });
  }
  files.sort((a, b) => a.language.localeCompare(b.language));
  return { files };
}

function pathLanguage(language) {
  if (!language || /[\\/]/.test(language) || language.includes('..')) return null;
  return language;
}

async function syncOneFile({
  filePath,
  language,
  projectId,
  format,
  strictPlurals,
  apiKey,
  release,
}) {
  const binary = format === 'xlsx';
  const file = fs.readFileSync(filePath);
  const data = format ? undefined : JSON.parse(file.toString('utf8'));
  console.log(`Syncing ${filePath} → project ${projectId} (${language}) [latest]...`);
  const response = await axios.post(
    `${apiBase()}/api/sync`,
    format
      ? {
          projectId,
          languageCode: language,
          format,
          encoding: binary ? 'base64' : 'utf-8',
          raw: binary ? file.toString('base64') : file.toString('utf8'),
          ...(release ? { release } : {}),
        }
      : { projectId, languageCode: language, data, ...(release ? { release } : {}) },
    { headers: { 'x-api-key': apiKey } },
  );
  console.log('Sync complete:', response.data);
  for (const warning of response.data.warnings || []) {
    console.error(`Warning: ${warning.message}`);
  }
  return reportMissingPlurals(language, response.data.locale || data, { strict: strictPlurals });
}

program
  .name('lexisync')
  .description('LexiSync CLI — sync, pull, publish versioned catalogs (Locize-style)')
  .version(require('../package.json').version);

program
  .command('init')
  .description('Create a new organization and store API keys locally')
  .option('-n, --name <name>', 'Organization name', 'My Org')
  .option('-u, --api-url <url>', 'LexiSync API base URL')
  .option(
    '--api-key <key>',
    'Existing API key to store when the organization already exists (its key cannot be shown again)',
  )
  .action(async (options) => {
    try {
      if (options.apiUrl) config.set('apiUrl', options.apiUrl);
      console.log(`Initializing LexiSync for: ${options.name}...`);

      const base = apiBase();
      const response = await axios.post(`${base}/api/organizations`, { name: options.name });
      const { id, publicApiKey, apiKey } = response.data;

      if (!apiKey) {
        // Existing organization: API keys are stored hashed, so the server returns null.
        const settingsUrl = `${base}/settings/api-keys`;
        config.set('organizationId', id);
        const message =
          `Organization exists, key not retrievable; create/rotate one at ${settingsUrl} ` +
          'or pass --api-key <key>.';
        if (options.apiKey) {
          config.set('apiKey', options.apiKey);
          if (publicApiKey) config.set('publicApiKey', publicApiKey);
          console.log(`\n${message}`);
          console.log('Stored the key from --api-key.');
          console.log(`Organization ID: ${id}`);
          return;
        }
        console.error(`\n${message}`);
        process.exitCode = 1;
        return;
      }

      config.set('apiKey', apiKey);
      if (publicApiKey) config.set('publicApiKey', publicApiKey);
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
  .description('Upload a local locale file to the working copy (latest)')
  .option(
    '-f, --file <path>',
    'Locale file, or a pattern such as ./locales/{lng}.json',
    './locales.json',
  )
  .option('-p, --project <id>', 'Project ID (or set in config)')
  .option(
    '-l, --lang <code>',
    'Language code. With {lng} this filters; otherwise the default is en',
    'en',
  )
  .option(
    '--format <id>',
    'File format (json-nested, yaml, po, xliff-1.2, android-xml, strings, csv, xlsx, ...)',
  )
  .option(
    '--strict-plurals',
    'Exit 1 when a CLDR plural form is missing (i18next falls back to _other)',
  )
  .option(
    '--release <name>',
    'Also add the synced keys to this open source release (and newer open releases)',
  )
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
      const targets = options.file.includes('{lng}')
        ? patternFiles(options.file)
        : { files: [{ language: options.lang, filePath: path.resolve(options.file) }] };
      if (targets.error) {
        console.error(`Error: ${targets.error}`);
        process.exitCode = 1;
        return;
      }
      let files = targets.files;
      if (options.file.includes('{lng}') && optionPassed(['-l', '--lang'])) {
        files = files.filter((file) => file.language === options.lang);
      }
      if (!files.length) {
        console.error(
          options.file.includes('{lng}') && optionPassed(['-l', '--lang'])
            ? `Error: No file matched ${options.file} for language ${options.lang}.`
            : `Error: No files matched ${options.file}.`,
        );
        process.exitCode = 1;
        return;
      }
      let pluralExit = 0;
      for (const file of files) {
        const code = await syncOneFile({
          filePath: file.filePath,
          language: file.language,
          projectId,
          format: options.format,
          strictPlurals: options.strictPlurals,
          apiKey,
          release: options.release,
        });
        if (code) pluralExit = code;
      }
      if (pluralExit) process.exitCode = pluralExit;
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
  .option(
    '-l, --lang <code>',
    'Language code. With {lng} this filters; otherwise the default is en',
    'en',
  )
  .option('-v, --version <name>', 'Catalog version (latest | production | 1.0.0)', 'latest')
  .option(
    '-o, --out <path>',
    'Output file, or a pattern such as ./locales/{lng}.json',
    './locales.json',
  )
  .option(
    '--format <id>',
    'File format (json-nested, yaml, po, xliff-1.2, android-xml, strings, csv, xlsx, ...)',
  )
  .option(
    '--strict-plurals',
    'Exit 1 when a CLDR plural form is missing (i18next falls back to _other)',
  )
  .action(async (options) => {
    const projectId = options.project || config.get('projectId');
    if (!projectId) {
      console.error('Error: Pass --project <id> or set projectId in config.');
      process.exitCode = 1;
      return;
    }
    try {
      if (!options.format && options.out.includes('{lng}')) {
        console.error('Error: {lng} in --out needs --format, so every language is written.');
        process.exitCode = 1;
        return;
      }
      if (options.format) {
        const apiKey = config.get('apiKey');
        if (!apiKey) {
          console.error('Error: Not authenticated. Run lexisync init or set apiKey in config.');
          process.exitCode = 1;
          return;
        }
        const patterned = options.out.includes('{lng}');
        if (patterned && options.out.split('{lng}').length !== 2) {
          console.error('Error: The path pattern must contain {lng} once.');
          process.exitCode = 1;
          return;
        }
        if (patterned && ONE_FILE_FORMATS.has(options.format)) {
          console.error(
            `Error: ${options.format} is one file for every language. Use --out without {lng}.`,
          );
          process.exitCode = 1;
          return;
        }
        const filterLanguage = !patterned || optionPassed(['-l', '--lang']);
        const result = await downloadCatalog({
          apiUrl: apiBase(),
          apiKey,
          projectId,
          version: options.version,
          format: options.format,
          language: filterLanguage ? options.lang : undefined,
          namespace: options.namespace,
        });
        const files = result.files || [];
        if (!files.length) {
          console.error('Error: The server returned no files.');
          process.exitCode = 1;
          return;
        }
        for (const file of files) {
          let target;
          if (patterned) {
            const language = pathLanguage(file.language);
            if (!language) {
              console.error(
                'Error: {lng} needs one file per language, and a file had no language.',
              );
              process.exitCode = 1;
              return;
            }
            target = path.resolve(options.out.replaceAll('{lng}', language));
            fs.mkdirSync(path.dirname(target), { recursive: true });
          } else if (files.length === 1) {
            target = path.resolve(options.out);
            fs.mkdirSync(path.dirname(target), { recursive: true });
          } else {
            const dir = path.resolve(options.out);
            fs.mkdirSync(dir, { recursive: true });
            target = path.join(dir, file.filename);
          }
          const body =
            file.encoding === 'base64' ? Buffer.from(file.content, 'base64') : file.content;
          fs.writeFileSync(target, body);
          console.log(`Wrote ${target} (${file.filename})`);
          for (const warning of file.warnings || []) console.error(`Warning: ${warning.message}`);
        }
        const locales = result.locales || {};
        let pluralExit = 0;
        for (const [lang, locale] of Object.entries(locales)) {
          const code = reportMissingPlurals(lang, locale, { strict: options.strictPlurals });
          if (code) pluralExit = code;
        }
        if (pluralExit) process.exitCode = pluralExit;
        return;
      }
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
      const pluralExit = reportMissingPlurals(options.lang, resource, {
        strict: options.strictPlurals,
      });
      if (pluralExit) process.exitCode = pluralExit;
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
  .option('-s, --source-language <lng>', 'Deprecated alias of --reference-language', '')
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
      console.error('Error: --reference-language must be a valid BCP-47 tag (e.g. en, nl, en-US).');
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

// ─── Phase 2: quality gates ───────────────────────────────────────────

function projectIdOrDie() {
  const id = config.get('projectId');
  if (!id) {
    console.error('Error: projectId not set. Run: lexisync config set project-id <id>');
    process.exit(1);
  }
  return id;
}

function authHeaders() {
  const apiKey = config.get('apiKey');
  if (!apiKey) {
    console.error("Error: Not authenticated. Run 'lexisync init' first.");
    process.exit(1);
  }
  return { 'x-api-key': apiKey, 'Content-Type': 'application/json' };
}

program
  .command('check')
  .description('Run localization quality checks (CI-friendly; exit 1 if not ready)')
  .option('-e, --environment <env>', 'Environment label (preview|production)', 'preview')
  .option('-l, --language <codes>', 'Comma-separated languages to check')
  .option('--json', 'Print full JSON report')
  .action(async (options) => {
    const projectId = projectIdOrDie();
    const languages = options.language
      ? options.language
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    try {
      const version = options.environment === 'production' ? 'production' : undefined;
      const res = await axios.post(
        `${apiBase()}/api/v1/projects/${projectId}/check`,
        { languages, version, persist: true },
        { headers: authHeaders() },
      );
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
      } else {
        console.log(`ready: ${data.ready ? 'yes' : 'NO'}`);
        console.log(`checked: ${data.checked}`);
        console.log(`blocking: ${data.blockingCount}`);
        if (data.byCode) {
          console.log('by code:');
          for (const [k, v] of Object.entries(data.byCode)) {
            console.log(`  ${k}: ${v}`);
          }
        }
        if (data.blocking?.length) {
          console.log('top blockers:');
          for (const b of data.blocking.slice(0, 15)) {
            console.log(
              `  [${b.severity}] ${b.code} ${b.namespace}/${b.identifier} @${b.languageCode}: ${b.message}`,
            );
          }
        }
      }
      if (!data.ready) process.exitCode = 1;
    } catch (err) {
      console.error('Error:', err.response?.data?.error || err.message);
      process.exitCode = 1;
    }
  });

program
  .command('status')
  .description('Readiness summary per language')
  .option('-l, --language <code>', 'Single language')
  .option('--json', 'Print JSON')
  .action(async (options) => {
    const projectId = projectIdOrDie();
    try {
      const q = options.language ? `?language=${encodeURIComponent(options.language)}` : '';
      const res = await axios.get(`${apiBase()}/api/v1/projects/${projectId}/status${q}`, {
        headers: authHeaders(),
      });
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      if (data.language) {
        const l = data.language;
        console.log(
          `${l.language}${l.isReference ? ' (reference)' : ''}: ready=${l.ready} filled=${l.filled}/${l.keys} empty=${l.empty} stale=${l.stale} errors=${l.errors} unapproved=${l.unapproved}`,
        );
        if (!l.ready) process.exitCode = 1;
        return;
      }
      console.log(`reference: ${data.referenceLng}  overall ready: ${data.ready ? 'yes' : 'NO'}`);
      for (const l of data.languages || []) {
        const mark = l.ready ? '✓' : '✗';
        console.log(
          `  ${mark} ${l.language.padEnd(8)} filled ${String(l.filled).padStart(4)}/${l.keys}  empty ${l.empty}  stale ${l.stale}  err ${l.errors}  unapproved ${l.unapproved}`,
        );
      }
      if (!data.ready) process.exitCode = 1;
    } catch (err) {
      console.error('Error:', err.response?.data?.error || err.message);
      process.exitCode = 1;
    }
  });

program
  .command('diff')
  .description('Working copy changes since a published version')
  .option('--since <version>', 'Published version tag', 'production')
  .option('--json', 'Print JSON')
  .action(async (options) => {
    const projectId = projectIdOrDie();
    try {
      const res = await axios.get(
        `${apiBase()}/api/v1/projects/${projectId}/diff?since=${encodeURIComponent(options.since)}`,
        { headers: authHeaders() },
      );
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      console.log(
        `since ${data.version}: +${data.counts.added} ~${data.counts.changed} -${data.counts.removed}`,
      );
      for (const c of (data.changed || []).slice(0, 30)) {
        console.log(`  ~ ${c.namespace}/${c.identifier} @${c.languageCode}`);
      }
      for (const a of (data.added || []).slice(0, 20)) {
        console.log(`  + ${a.namespace}/${a.identifier} @${a.languageCode}`);
      }
      for (const r of (data.removed || []).slice(0, 20)) {
        console.log(`  - ${r.namespace}/${r.identifier} @${r.languageCode}`);
      }
    } catch (err) {
      console.error('Error:', err.response?.data?.error || err.message);
      process.exitCode = 1;
    }
  });

program
  .command('review')
  .description('Review-lite: approve|reject|reopen a translation')
  .argument('<action>', 'approve|reject|reopen')
  .requiredOption('--key <identifier>', 'Key identifier')
  .requiredOption('--lang <code>', 'Language code')
  .option('--namespace <ns>', 'Namespace', 'common')
  .action(async (action, options) => {
    const projectId = projectIdOrDie();
    if (!['approve', 'reject', 'reopen'].includes(action)) {
      console.error('action must be approve|reject|reopen');
      process.exitCode = 1;
      return;
    }
    try {
      const res = await axios.post(
        `${apiBase()}/api/v1/projects/${projectId}/review`,
        {
          action,
          identifier: options.key,
          namespace: options.namespace,
          languageCode: options.lang,
        },
        { headers: authHeaders() },
      );
      console.log(JSON.stringify(res.data?.data || res.data, null, 2));
    } catch (err) {
      console.error('Error:', err.response?.data?.error || err.message);
      process.exitCode = 1;
    }
  });

// ─── CLI OAuth auth ────────────────────────────────────────────────────────

const crypto = require('crypto');
const http = require('http');
const { exec } = require('child_process');

function openBrowser(target) {
  const cmd =
    process.platform === 'darwin'
      ? `open ${JSON.stringify(target)}`
      : process.platform === 'win32'
        ? `start "" ${JSON.stringify(target)}`
        : `xdg-open ${JSON.stringify(target)}`;
  exec(cmd);
}

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

program
  .command('auth')
  .description('Authenticate the CLI via browser OAuth (stores API key in config)')
  .argument('<url>', 'LexiSync base URL (e.g. http://localhost:3000)')
  .action(async (url) => {
    try {
      const base = String(url).replace(/\/$/, '');
      config.set('apiUrl', base);

      const verifier = base64Url(crypto.randomBytes(32));
      const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
      const state = base64Url(crypto.randomBytes(16));

      const port = 8765;
      const redirectUri = `http://localhost:${port}/callback`;

      const code = await new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
          const u = new URL(req.url, `http://localhost:${port}`);
          if (u.pathname !== '/callback') {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const err = u.searchParams.get('error');
          const c = u.searchParams.get('code');
          const st = u.searchParams.get('state');
          if (err) {
            // Static text only: never reflect the query parameter into the response.
            res.statusCode = 400;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.end('Authentication failed. Check your terminal for details.');
            server.close();
            reject(new Error(err));
            return;
          }
          if (!c || st !== state) {
            res.statusCode = 400;
            res.end('Invalid callback');
            return;
          }
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end('Authentication successful. You can close this window.');
          server.close();
          resolve(c);
        });
        server.listen(port, () => {
          const authUrl = `${base}/api/cli/authorize?redirect_uri=${encodeURIComponent(
            redirectUri,
          )}&state=${encodeURIComponent(state)}&code_challenge=${encodeURIComponent(
            challenge,
          )}&code_challenge_method=S256`;
          console.log('Opening browser for authentication...');
          console.log(authUrl);
          openBrowser(authUrl);
        });
        setTimeout(
          () => {
            server.close();
            reject(new Error('Timed out waiting for auth callback'));
          },
          5 * 60 * 1000,
        );
      });

      const tokenRes = await axios.post(`${base}/api/cli/token`, {
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
      });
      const token = tokenRes.data.token;
      if (!token) throw new Error('No token returned');
      config.set('apiKey', token);
      console.log('Authenticated. API key stored in config.');
    } catch (err) {
      console.error(`Error: ${err.response?.data?.error || err.message}`);
      process.exitCode = 1;
    }
  });

program
  .command('auth-token')
  .description('Print the stored API token (like gh auth token)')
  .action(() => {
    const token = config.get('apiKey');
    if (!token) {
      console.error('Error: Not authenticated. Run lexisync auth <url>.');
      process.exitCode = 1;
      return;
    }
    console.log(token);
  });

// ─── SR-02: source releases ────────────────────────────────────────────────

/** Flatten nested locale JSON into dotted identifiers (arrays keep their index). */
function flattenLocaleKeys(value, prefix, out) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      flattenLocaleKeys(v, prefix ? `${prefix}.${k}` : k, out);
    }
    return out;
  }
  if (prefix) out.push(prefix);
  return out;
}

function localeNamespace(filePath) {
  const stem = path.basename(filePath).replace(/\.json$/i, '');
  // en.json / nl-NL.json are language files: keys live in the default namespace.
  return /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(stem) ? 'common' : stem;
}

/**
 * Read { namespace, identifier } pairs from a locale JSON file, a directory of
 * <namespace>.json files, or a JSON array of key refs.
 */
function readKeysFrom(target) {
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) throw new Error(`--keys-from: ${target} does not exist`);
  const seen = new Set();
  const out = [];
  const add = (namespace, identifier) => {
    const k = `${namespace}\u0000${identifier}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ namespace, identifier });
  };
  const readFile = (filePath, namespace) => {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(data)) {
      for (const item of data) {
        if (item && typeof item === 'object' && typeof item.identifier === 'string') {
          add(typeof item.namespace === 'string' ? item.namespace : namespace, item.identifier);
        } else if (typeof item === 'string') {
          add(namespace, item);
        }
      }
      return;
    }
    for (const id of flattenLocaleKeys(data, '', [])) add(namespace, id);
  };
  if (fs.statSync(abs).isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const filePath = path.join(abs, name);
      if (!fs.statSync(filePath).isFile()) continue;
      readFile(filePath, localeNamespace(filePath));
    }
  } else {
    readFile(abs, localeNamespace(abs));
  }
  return out;
}

function releaseError(err) {
  const e = err.response?.data?.error;
  const msg = e && typeof e === 'object' ? `${e.message} (${e.code})` : e || err.message;
  console.error(`Error: ${msg}`);
  process.exitCode = 1;
}

const releaseCmd = program
  .command('release')
  .description('Manage source releases (named source versions with their own key manifest)');

releaseCmd
  .command('create')
  .description(
    'Register a source release (idempotent); freezes the previous open release by default',
  )
  .argument('<name>', 'Release name / CDN version tag (e.g. 2.14.0, next)')
  .option('-p, --project <id>', 'Project ID')
  .option('--from <basedOn>', 'Copy the key manifest from this release')
  .option('--no-freeze-previous', 'Do not freeze the previous open release')
  .option(
    '--keys-from <path>',
    'Seed keys from a locale JSON file or a directory of <namespace>.json files',
  )
  .option('--json', 'Print JSON')
  .action(async (name, options) => {
    const projectId = options.project || projectIdOrDie();
    try {
      const body = { name, createdBy: 'cli' };
      if (options.from) body.basedOn = options.from;
      if (options.freezePrevious === false) body.freezePrevious = false;
      if (options.keysFrom) body.keys = readKeysFrom(options.keysFrom);
      const res = await axios.post(
        `${apiBase()}/api/v1/projects/${encodeURIComponent(projectId)}/releases`,
        body,
        { headers: authHeaders() },
      );
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      const r = data.release;
      console.log(
        `${data.created ? 'Created' : 'Exists'} release ${r.name} (${r.status}), ${r.keyCount} keys`,
      );
      if (data.keys?.missing?.length) {
        console.error(`Warning: ${data.keys.missing.length} key(s) not found in the project`);
      }
      if (data.frozenPrevious) {
        console.log(
          `Froze previous release ${data.frozenPrevious.name} (${data.frozenPrevious.pinCount} pins from ${data.frozenPrevious.pinSource})`,
        );
      }
    } catch (err) {
      releaseError(err);
    }
  });

releaseCmd
  .command('list')
  .description('List source releases')
  .option('-p, --project <id>', 'Project ID')
  .option('--json', 'Print JSON')
  .action(async (options) => {
    const projectId = options.project || projectIdOrDie();
    try {
      const res = await axios.get(
        `${apiBase()}/api/v1/projects/${encodeURIComponent(projectId)}/releases`,
        { headers: authHeaders() },
      );
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      if (!data.releases?.length) {
        console.log('No source releases.');
        return;
      }
      for (const r of data.releases) {
        console.log(
          `${r.name.padEnd(16)} ${r.status.padEnd(8)} keys ${String(r.keyCount).padStart(5)}  pins ${String(r.pinCount).padStart(5)}  created ${r.createdAt}`,
        );
      }
    } catch (err) {
      releaseError(err);
    }
  });

releaseCmd
  .command('freeze')
  .description('Freeze a source release and pin its values')
  .argument('<name>', 'Release name')
  .option('-p, --project <id>', 'Project ID')
  .option('--json', 'Print JSON')
  .action(async (name, options) => {
    const projectId = options.project || projectIdOrDie();
    try {
      const res = await axios.post(
        `${apiBase()}/api/v1/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(name)}/freeze`,
        {},
        { headers: authHeaders() },
      );
      const data = res.data?.data || res.data;
      if (options.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      const r = data.release;
      console.log(
        data.changed
          ? `Froze release ${r.name} (${r.pinCount} pins from ${data.pinSource})`
          : `Release ${r.name} is already ${r.status}`,
      );
    } catch (err) {
      releaseError(err);
    }
  });

program.parse(process.argv);
