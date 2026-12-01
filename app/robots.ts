import type { MetadataRoute } from 'next';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/**
 * Allow Google to index marketing + docs (each docs topic is its own URL).
 * Keep app/auth/API/CDN private.
 * {NEXT_PUBLIC_APP_URL}/robots.txt
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/docs', '/docs/*'],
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
        allow: ['/', '/docs', '/docs/*'],
        disallow: ['/dashboard', '/login', '/onboarding', '/api/', '/cdn/'],
      },
    ],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
