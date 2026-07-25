import type { MetadataRoute } from 'next';
import { isPricingEnabled } from '@/lib/features';
import { DOC_SECTIONS } from '@/lib/docs';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(/\/$/, '');

/**
 * Public URLs for search engines. Each docs topic is its own indexable URL.
 * https://lexisync.app/sitemap.xml
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pricing = isPricingEnabled();

  const entries: MetadataRoute.Sitemap = [
    {
      url: SITE,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${SITE}/docs`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
  ];

  // Per-section docs pages — flat URLs, each with its own description.
  for (const s of DOC_SECTIONS) {
    if (s.requiresPricing && !pricing) continue;
    entries.push({
      url: `${SITE}/docs/${s.slug}`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.8,
      // Next.js MetadataRoute.Sitemap ignores custom `description`, but we keep
      // this for clarity; OpenGraph pulls the real description from each page.
    });
  }

  if (pricing) {
    entries.push({
      url: `${SITE}/pricing`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    });
  }

  return entries;
}
