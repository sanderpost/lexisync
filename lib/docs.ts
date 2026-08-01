import { ReactNode } from 'react';
import { isPricingEnabled } from '@/lib/features';

export type DocSectionId =
  | 'get-started'
  | 'dashboard'
  | 'concepts'
  | 'workflow'
  | 'translation-flow'
  | 'revisions'
  | 'npm'
  | 'cli'
  | 'i18next'
  | 'react'
  | 'cdn'
  | 'api'
  | 'keys'
  | 'ai'
  | 'auto-translate'
  | 'plans'
  | 'billing'
  | 'errors';

export type DocSection = {
  slug: DocSectionId;
  label: string;
  group: 'getting-started' | 'dashboard' | 'concepts' | 'publish' | 'sdk' | 'cdn' | 'api' | 'ops';
  title: string;
  description: string;
  /** Pricing/plan-aware: hidden when pricing flag is off */
  requiresPricing?: boolean;
};

export const DOC_SECTIONS: DocSection[] = [
  {
    slug: 'get-started',
    label: 'Get started',
    group: 'getting-started',
    title: 'Get started with LexiSync',
    description:
      'Sign in, create a project, push source strings, and publish a CDN version in under five minutes.',
  },
  {
    slug: 'dashboard',
    label: 'Dashboard UI',
    group: 'dashboard',
    title: 'Dashboard UI — user guide',
    description:
      'Tour of the LexiSync dashboard: projects, catalog editor, publishes, releases, billing.',
  },
  {
    slug: 'concepts',
    label: 'Concepts',
    group: 'concepts',
    title: 'Concepts — LexiSync data model',
    description:
      'Organizations, projects, namespaces, keys, revisions, manifests, and CDN versions explained.',
  },
  {
    slug: 'workflow',
    label: 'Publish workflow',
    group: 'publish',
    title: 'Locize-style publish workflow',
    description: 'The end-to-end flow: push source, translate, publish, ship, rollback.',
  },
  {
    slug: 'translation-flow',
    label: 'Translation flow',
    group: 'publish',
    title: 'Translation workflow — visual diagrams',
    description:
      'End-to-end visual guide: source → translate → review → publish → ship, with per-state actions, quality gates, and a guided Get-to-CDN checklist.',
  },
  {
    slug: 'revisions',
    label: 'Revisions & rollback',
    group: 'publish',
    title: 'Revisions, manifests, and rollback',
    description:
      'Reproducible history for every write and every publish. Restore a CDN tag without rewriting the editor.',
  },
  {
    slug: 'npm',
    label: 'npm: lexisync',
    group: 'sdk',
    title: 'npm package — lexisync',
    description:
      'Official CLI, i18next backend, and small HTTP client for Node.js, CI, and build tools.',
  },
  {
    slug: 'cli',
    label: 'CLI reference',
    group: 'sdk',
    title: 'CLI reference — lexisync',
    description:
      'Command-line interface for syncing, pulling, and publishing translations from CI or your laptop.',
  },
  {
    slug: 'i18next',
    label: 'i18next backend',
    group: 'sdk',
    title: 'i18next backend — lexisync',
    description:
      'Wire i18next to load from LexiSync CDN, with saveMissing back into the working copy.',
  },
  {
    slug: 'react',
    label: 'React SDK',
    group: 'sdk',
    title: 'React SDK — lexisync-react',
    description: 'Provider, hooks, and components for loading translations in React apps.',
  },
  {
    slug: 'cdn',
    label: 'CDN',
    group: 'cdn',
    title: 'Hosted CDN — versioned catalogs',
    description:
      'Versioned JSON catalogs served from the edge. Floating tags for apps, immutable hashes for builds.',
  },
  {
    slug: 'api',
    label: 'HTTP API',
    group: 'api',
    title: 'HTTP API — v1',
    description:
      'REST endpoints for projects, namespaces, keys, translations, versions, and publishing.',
  },
  {
    slug: 'keys',
    label: 'API keys',
    group: 'api',
    title: 'API keys & scopes',
    description:
      'Secret and public keys, scoped credentials, rotation, and how to use them safely.',
  },
  {
    slug: 'ai',
    label: 'AI translate',
    group: 'ops',
    title: 'AI translate',
    description:
      'Background AI translation via Vercel AI Gateway. Cooldowns, scoping, and origin tracking.',
  },
  {
    slug: 'auto-translate',
    label: 'Auto-translate',
    group: 'ops',
    title: 'Automated language intelligence',
    description:
      'Translation memory, glossary, style guide, jobs, budgets, provenance, and auto-translate policies.',
  },
  {
    slug: 'plans',
    label: 'Plans & limits',
    group: 'ops',
    title: 'Plans and limits',
    description: 'Free and Pro plan limits, CDN throughput, source words, and enrollment.',
    requiresPricing: true,
  },
  {
    slug: 'billing',
    label: 'Billing',
    group: 'ops',
    title: 'Billing & Stripe',
    description: 'Stripe Checkout, customer portal, grace window, and downgrade behavior.',
    requiresPricing: true,
  },
  {
    slug: 'errors',
    label: 'Errors',
    group: 'ops',
    title: 'Errors & status codes',
    description: 'API status codes, retry semantics, and common root causes.',
  },
];

export function getDocSection(slug: string): DocSection | null {
  return DOC_SECTIONS.find((s) => s.slug === slug) ?? null;
}

export function getVisibleDocSections(): DocSection[] {
  const pricing = isPricingEnabled();
  return DOC_SECTIONS.filter((s) => pricing || !s.requiresPricing);
}

export const DOC_GROUPS: Array<{ id: DocSection['group']; label: string }> = [
  { id: 'getting-started', label: 'Getting started' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'concepts', label: 'Concepts' },
  { id: 'publish', label: 'Publishing' },
  { id: 'sdk', label: 'SDKs & CLI' },
  { id: 'cdn', label: 'CDN' },
  { id: 'api', label: 'API' },
  { id: 'ops', label: 'Operations' },
];

/**
 * A renderer for a single docs section. Components must be defined in
 * `components/docs/sections.tsx` so the [slug] page is a thin shell.
 */
export type DocSectionRenderer = () => ReactNode;
