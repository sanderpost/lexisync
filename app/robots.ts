import type { MetadataRoute } from 'next';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/**
 * Allow Google to index the marketing home. Product docs live on
 * https://lexisync.app. Keep app/auth/API/CDN private.
 * {NEXT_PUBLIC_APP_URL}/robots.txt
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/'],
        disallow: [
          '/dashboard',
          '/dashboard/',
          '/login',
          '/onboarding',
          '/onboarding/',
          '/api/',
          '/cdn/',
          '/api/cdn/',
        ],
      },
      {
        userAgent: 'Googlebot',
        allow: ['/'],
        disallow: ['/dashboard', '/login', '/onboarding', '/api/', '/cdn/'],
      },
    ],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
