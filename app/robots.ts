import type { MetadataRoute } from 'next';

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync.app').replace(/\/$/, '');

/**
 * Allow Google to index marketing + docs; keep app/auth/API private.
 * https://lexisync.app/robots.txt
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/docs', '/pricing'],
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
      // Be explicit for Googlebot
      {
        userAgent: 'Googlebot',
        allow: ['/', '/docs', '/pricing'],
        disallow: ['/dashboard', '/login', '/onboarding', '/api/', '/cdn/'],
      },
    ],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
