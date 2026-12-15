// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
  site: 'https://lexisync.app',
  integrations: [
    starlight({
      title: 'LexiSync',
      description:
        'Open-source translation management. Self-host with Docker and publish versioned CDN catalogs.',
      favicon: '/favicon.svg',
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/sanderpost/lexisync',
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/sanderpost/lexisync/edit/main/site/src/content/docs/',
      },
      sidebar: [
        { label: 'Overview', slug: '' },
        {
          label: 'Getting started',
          items: [{ slug: 'get-started' }],
        },
        {
          label: 'Self-hosting',
          items: [
            { slug: 'self-hosting/configuration' },
            { slug: 'self-hosting/reverse-proxy' },
            { slug: 'self-hosting/upgrade' },
            { slug: 'self-hosting/scaling' },
          ],
        },
        {
          label: 'Dashboard',
          items: [{ slug: 'dashboard' }],
        },
        {
          label: 'Editor',
          items: [
            { slug: 'editor' },
            { slug: 'editor/shortcuts' },
            { slug: 'editor/view-settings' },
            { slug: 'editor/assist' },
            { slug: 'editor/plurals-variants' },
            { slug: 'editor/drafts-publishing' },
            { slug: 'editor/comments-screenshots' },
            { slug: 'editor/history' },
            { slug: 'editor/live' },
          ],
        },
        {
          label: 'Concepts',
          items: [{ slug: 'concepts' }],
        },
        {
          label: 'Publishing',
          items: [
            { slug: 'workflow' },
            { slug: 'translation-flow' },
            { slug: 'revisions' },
          ],
        },
        {
          label: 'SDKs & CLI',
          items: [
            { slug: 'cli' },
            { slug: 'ci' },
            { slug: 'npm' },
            { slug: 'i18next' },
            { slug: 'react' },
            { slug: 'mcp' },
          ],
        },
        {
          label: 'CDN',
          items: [{ slug: 'cdn' }],
        },
        {
          label: 'API',
          items: [{ slug: 'api' }, { slug: 'keys' }, { slug: 'webhooks' }],
        },
        {
          label: 'Operations',
          items: [{ slug: 'ai' }, { slug: 'auto-translate' }, { slug: 'errors' }],
        },
        {
          label: 'Project',
          items: [
            { slug: 'contributing' },
            { slug: 'security' },
            { slug: 'changelog' },
          ],
        },
      ],
    }),
  ],
});
