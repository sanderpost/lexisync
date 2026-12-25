/** Pure CDN & SDK formatting helpers safe for client components (no Prisma import). */

export function buildCdnSliceTemplate(
  cdnBase: string,
  projectId: string,
  version: string,
  lng: string,
  ns: string,
): string {
  return `${cdnBase.replace(/\/$/, '')}/${projectId}/${version}/${lng}/${ns}.json`;
}

export function buildSdkSnippet(opts: {
  projectId: string;
  cdnBase: string;
  version?: string;
  referenceLng?: string;
  firstNamespace?: string;
}): string {
  const version = opts.version || 'production';
  const fallbackLng = opts.referenceLng || 'en';
  const ns = opts.firstNamespace || 'common';
  return [
    `import { createLexiSyncI18n } from 'lexisync-react';`,
    '',
    `export const i18n = createLexiSyncI18n({`,
    `  projectId: '${opts.projectId}',`,
    `  cdnUrl: '${opts.cdnBase.replace(/\/$/, '')}',`,
    `  version: '${version}',`,
    `  fallbackLng: '${fallbackLng}',`,
    `  ns: ['${ns}'],`,
    `});`,
  ].join('\n');
}
