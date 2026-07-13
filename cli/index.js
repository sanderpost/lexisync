const { Command } = require('commander');
const conf = require('conf');
const axios = require('axios');
const path = require('path');
const fs = require('fs');

const config = conf({ projectName: 'lexisync-cli' });
const program = new Command();

function apiBase() {
  return (process.env.LEXISYNC_API_URL || config.get('apiUrl') || 'http://localhost:3000').replace(/\/$/, '');
}

program
  .name('lexisync')
  .description('CLI for LexiSync translation management')
  .version('1.0.0');

program
  .command('init')
  .description('Initialize LexiSync and create a new organization')
  .option('-n, --name <name>', 'Organization name', 'My Org')
  .option('-u, --api-url <url>', 'LexiSync API base URL')
  .action(async (options) => {
    try {
      if (options.apiUrl) config.set('apiUrl', options.apiUrl);
      console.log(`🚀 Initializing LexiSync for: ${options.name}...`);

      const response = await axios.post(`${apiBase()}/api/organizations`, {
        name: options.name,
      });

      const { id, publicApiKey, apiKey } = response.data;

      config.set('apiKey', apiKey);
      config.set('publicApiKey', publicApiKey);
      config.set('organizationId', id);

      console.log(`\n✅ Success!`);
      console.log(`Organization ID: ${id}`);
      console.log(`Public Key: ${publicApiKey}`);
      console.log(`\nNext: create a project in the dashboard, then run 'lexisync sync -p <projectId> -f ./locales.json'`);
    } catch (err) {
      console.error(`❌ Error: ${err.response?.data?.error || err.message}`);
    }
  });

program
  .command('sync')
  .description('Sync local translation files to LexiSync')
  .option('-f, --file <path>', 'Path to local JSON file', './locales.json')
  .option('-p, --project <id>', 'Project ID (or set in config)')
  .option('-l, --lang <code>', 'Language code', 'en')
  .action(async (options) => {
    const apiKey = config.get('apiKey');
    const projectId = options.project || config.get('projectId');
    if (!apiKey) {
      console.error(`❌ Error: Not authenticated. Run 'lexisync init' first.`);
      return;
    }
    if (!projectId) {
      console.error(`❌ Error: Pass --project <id> or set projectId in config after creating a project.`);
      return;
    }

    try {
      const filePath = path.resolve(options.file);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

      console.log(`🔄 Syncing ${filePath} → project ${projectId}...`);

      const response = await axios.post(
        `${apiBase()}/api/sync`,
        {
          projectId,
          languageCode: options.lang,
          data,
        },
        {
          headers: { 'x-api-key': apiKey },
        }
      );

      console.log(`🎉 Sync complete:`, response.data);
    } catch (err) {
      console.error(`❌ Error: ${err.response?.data?.error || err.message}`);
    }
  });

program.parse(process.argv);