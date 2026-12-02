#!/usr/bin/env node
// Seed script for UX review pass — creates a demo project with ~30 keys
// across 2 namespaces and 3 target languages (en source, de+fr targets),
// plus two seeded test accounts (owner + translator/member).
//
// Usage: DATABASE_URL=... SEED_ADMIN_PASSWORD=... node scripts/seed-ux-review.mjs
// Idempotent: safe to re-run per release.

import { PrismaClient } from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';

// Allow DATABASE_URL as fallback for Prisma env vars
if (!process.env.POSTGRES_PRISMA_URL && process.env.DATABASE_URL) {
  process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL;
}
if (!process.env.POSTGRES_URL_NON_POOLING && process.env.DATABASE_URL) {
  process.env.POSTGRES_URL_NON_POOLING = process.env.DATABASE_URL;
}

const prisma = new PrismaClient();

const OWNER_EMAIL = 'ux-review-owner@lexisync.test';
const TRANSLATOR_EMAIL = 'ux-review-translator@lexisync.test';
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD || PASSWORD.length < 12) {
  console.error('SEED_ADMIN_PASSWORD must be set (min 12 chars).');
  process.exit(1);
}
const ORG_NAME = 'UX Review Demo Org';
const PROJECT_NAME = 'UX Review Demo';
const NAMESPACES = ['common', 'editor'];
const LANGUAGES = [
  { code: 'en', name: 'English', isSource: true },
  { code: 'de', name: 'German', isSource: false },
  { code: 'fr', name: 'French', isSource: false },
];

function hashPassword(plain) {
  const salt = randomBytes(16);
  const key = scryptSync(plain, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

// ~30 keys across 2 namespaces
const KEYS = {
  common: [
    'app.title',
    'app.subtitle',
    'nav.dashboard',
    'nav.projects',
    'nav.settings',
    'nav.logout',
    'action.save',
    'action.cancel',
    'action.delete',
    'action.confirm',
    'action.copy',
    'status.loading',
    'status.empty',
    'status.error',
    'error.network',
  ],
  editor: [
    'editor.title',
    'editor.search.placeholder',
    'editor.filter.status',
    'editor.filter.language',
    'editor.column.source',
    'editor.column.translation',
    'editor.column.status',
    'editor.action.translate',
    'editor.action.publish',
    'editor.action.addLanguage',
    'editor.empty.noKeys',
    'editor.empty.noResults',
    'editor.publish.confirm',
    'editor.publish.success',
    'editor.status.draft',
  ],
};

const TRANSLATIONS = {
  en: {
    'app.title': 'LexiSync',
    'app.subtitle': 'Translation management for modern apps',
    'nav.dashboard': 'Dashboard',
    'nav.projects': 'Projects',
    'nav.settings': 'Settings',
    'nav.logout': 'Log out',
    'action.save': 'Save',
    'action.cancel': 'Cancel',
    'action.delete': 'Delete',
    'action.confirm': 'Confirm',
    'action.copy': 'Copy',
    'status.loading': 'Loading…',
    'status.empty': 'No data',
    'status.error': 'Something went wrong',
    'error.network': 'Network error. Please try again.',
    'editor.title': 'Translations',
    'editor.search.placeholder': 'Search keys…',
    'editor.filter.status': 'Status',
    'editor.filter.language': 'Language',
    'editor.column.source': 'Source',
    'editor.column.translation': 'Translation',
    'editor.column.status': 'Status',
    'editor.action.translate': 'AI Translate',
    'editor.action.publish': 'Publish',
    'editor.action.addLanguage': 'Add language',
    'editor.empty.noKeys': 'No keys yet. Sync from your app to get started.',
    'editor.empty.noResults': 'No keys match your search.',
    'editor.publish.confirm': 'Publish all approved translations?',
    'editor.publish.success': 'Published successfully',
    'editor.status.draft': 'Draft',
  },
  de: {
    'app.title': 'LexiSync',
    'nav.dashboard': 'Dashboard',
    'nav.projects': 'Projekte',
    'action.save': 'Speichern',
    'action.cancel': 'Abbrechen',
    'editor.title': 'Übersetzungen',
    'editor.search.placeholder': 'Schlüssel suchen…',
    'editor.action.publish': 'Veröffentlichen',
    'editor.empty.noKeys': 'Noch keine Schlüssel. Synchronisieren Sie Ihre App, um zu beginnen.',
    'editor.status.draft': 'Entwurf',
  },
  fr: {
    'app.title': 'LexiSync',
    'nav.dashboard': 'Tableau de bord',
    'action.save': 'Enregistrer',
    'action.cancel': 'Annuler',
    'editor.title': 'Traductions',
    'editor.action.publish': 'Publier',
    'editor.empty.noKeys': 'Pas encore de clés. Synchronisez votre application pour commencer.',
    'editor.status.draft': 'Brouillon',
  },
};

async function main() {
  const pwHash = hashPassword(PASSWORD);

  // 1. Create owner user
  const owner = await prisma.user.upsert({
    where: { email: OWNER_EMAIL },
    update: { passwordHash: pwHash, emailVerified: new Date() },
    create: {
      email: OWNER_EMAIL,
      name: 'UX Review Owner',
      passwordHash: pwHash,
      emailVerified: new Date(),
    },
  });
  console.log(`✓ Owner user: ${owner.email} (${owner.id})`);

  // 2. Create translator user
  const translator = await prisma.user.upsert({
    where: { email: TRANSLATOR_EMAIL },
    update: { passwordHash: pwHash, emailVerified: new Date() },
    create: {
      email: TRANSLATOR_EMAIL,
      name: 'UX Review Translator',
      passwordHash: pwHash,
      emailVerified: new Date(),
    },
  });
  console.log(`✓ Translator user: ${translator.email} (${translator.id})`);

  // 3. Create or find org
  let org = await prisma.organization.findFirst({ where: { name: ORG_NAME } });
  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: ORG_NAME,
        slug: 'ux-review-demo-org',
        onboardingComplete: true,
      },
    });
  } else {
    // Ensure onboarding is complete for seeded accounts (B1 fix)
    await prisma.organization.update({
      where: { id: org.id },
      data: { onboardingComplete: true },
    });
  }
  console.log(`✓ Organization: ${org.name} (${org.id})`);

  // 4. Memberships
  await prisma.membership.upsert({
    where: { userId_organizationId: { userId: owner.id, organizationId: org.id } },
    update: { role: 'owner' },
    create: { userId: owner.id, organizationId: org.id, role: 'owner' },
  });
  await prisma.membership.upsert({
    where: { userId_organizationId: { userId: translator.id, organizationId: org.id } },
    update: { role: 'member' },
    create: { userId: translator.id, organizationId: org.id, role: 'member' },
  });
  console.log('✓ Memberships created');

  // 5. Create or find project
  let project = await prisma.project.findFirst({
    where: { organizationId: org.id, name: PROJECT_NAME },
  });
  if (!project) {
    project = await prisma.project.create({
      data: {
        name: PROJECT_NAME,
        organizationId: org.id,
        referenceLng: 'en',
        sourceLanguage: 'en',
      },
    });
  }
  console.log(`✓ Project: ${project.name} (${project.id})`);

  // 6. Languages
  for (const lang of LANGUAGES) {
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId: project.id, code: lang.code } },
      update: { name: lang.name, isSource: lang.isSource },
      create: { projectId: project.id, code: lang.code, name: lang.name, isSource: lang.isSource },
    });
  }
  console.log(`✓ Languages: ${LANGUAGES.map((l) => l.code).join(', ')}`);

  // 7. Namespaces + keys + translations
  let keyCount = 0;
  for (const nsName of NAMESPACES) {
    const ns = await prisma.namespace.upsert({
      where: { projectId_name: { projectId: project.id, name: nsName } },
      update: {},
      create: { projectId: project.id, name: nsName },
    });

    const nsKeys = KEYS[nsName] || [];
    for (const identifier of nsKeys) {
      const key = await prisma.key.upsert({
        where: { namespaceId_identifier: { namespaceId: ns.id, identifier } },
        update: {},
        create: { namespaceId: ns.id, identifier },
      });
      keyCount++;

      // Translations per language
      for (const lang of LANGUAGES) {
        const value = TRANSLATIONS[lang.code]?.[identifier];
        if (!value) continue; // not all keys translated in all langs (intentional gaps)
        await prisma.translation.upsert({
          where: { keyId_languageCode: { keyId: key.id, languageCode: lang.code } },
          update: { value, contentStatus: 'active' },
          create: {
            keyId: key.id,
            languageCode: lang.code,
            value,
            contentStatus: 'active',
            origin: lang.code === 'en' ? 'sync' : 'human',
          },
        });
      }
    }
  }
  console.log(`✓ Created ${keyCount} keys across ${NAMESPACES.length} namespaces`);

  // Summary
  console.log('\n═══════════════════════════════════════════════════');
  console.log('UX Review Seed — DONE');
  console.log('═══════════════════════════════════════════════════');
  console.log(`DEMO_PROJECT_ID=${project.id}`);
  console.log(`DEMO_ORG_ID=${org.id}`);
  console.log(`DEMO_SEED_VERSION=ux-review-${new Date().toISOString().slice(0, 10)}`);
  console.log(`OWNER_EMAIL=${OWNER_EMAIL}`);
  console.log(`TRANSLATOR_EMAIL=${TRANSLATOR_EMAIL}`);
  console.log('PASSWORD=<the SEED_ADMIN_PASSWORD you supplied>');
  console.log('═══════════════════════════════════════════════════');
  console.log(
    '\nCredentials (except the password you supplied) written to stdout only. Store in docs/ux-baseline/<release>/credentials.md (gitignored).',
  );
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
