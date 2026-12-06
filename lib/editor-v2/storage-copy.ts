/**
 * ED-25: storage-neutral publish copy (NL + EN). LexiSync writes published
 * catalogs to whatever CDN storage the instance is configured with
 * (`CDN_STORAGE=fs` or blob storage), so user-facing text never names a
 * hosting vendor.
 */
export type StorageCopy = {
  publishHint: string;
  confirmUpload: string;
  uploadIssues: (version: string, error: string) => string;
  storageWarning: string;
};

export const STORAGE_COPY: Record<'en' | 'nl', StorageCopy> = {
  en: {
    publishHint:
      'Publish freezes the full catalog to the CDN storage (file system or blob storage, as configured). Floating tags (e.g. production) are live immediately; content-hash URLs stay cached for 1 year.',
    confirmUpload: 'Uploads to the CDN storage',
    uploadIssues: (version, error) =>
      `Published “${version}” to DB but the CDN storage upload had issues: ${error}`,
    storageWarning: 'CDN storage warning',
  },
  nl: {
    publishHint:
      'Publiceren bevriest de volledige catalogus in de CDN-opslag (bestandssysteem of blob-opslag, zoals ingesteld). Zwevende tags (bijv. production) zijn direct live; content-hash-URL’s blijven 1 jaar in de cache.',
    confirmUpload: 'Uploadt naar de CDN-opslag',
    uploadIssues: (version, error) =>
      `“${version}” is in de database gepubliceerd, maar het uploaden naar de CDN-opslag gaf problemen: ${error}`,
    storageWarning: 'Waarschuwing CDN-opslag',
  },
};

/** Copy for the UI language (`nl`, `nl-BE` → Dutch; everything else English). */
export function storageCopy(lng?: string | null): StorageCopy {
  return lng && lng.toLowerCase().split('-')[0] === 'nl' ? STORAGE_COPY.nl : STORAGE_COPY.en;
}
