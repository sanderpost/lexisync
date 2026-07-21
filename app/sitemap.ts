import type { MetadataRoute } from 'next';
import { isPricingEnabled } from '@/lib/features';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(/\/$/, '');

/**
 * Public URLs for search engines.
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

  if (pricing) {
    entries.push({
      url: `${SITE}/pricing`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.8,
    });
  }

  return entries;
}
