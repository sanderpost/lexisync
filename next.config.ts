import type { NextConfig } from 'next';
import { docsSiteRedirects } from './lib/docs-redirects';
import { resolveBuildVersion } from './lib/build-version';

const securityHeaders = [
  // Static headers; CDN host stays untouched (see matcher below).
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  // Permissions policy — disable APIs the SaaS doesn't need.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  // Clickjacking: nothing in the app is meant to be embedded (frame-ancestors 'none' in the CSP too).
  { key: 'X-Frame-Options', value: 'DENY' },
  // The Content-Security-Policy (enforcing, with a nonce) and HSTS (https only) are set per
  // request in proxy.ts, see lib/csp.ts and docs/security-headers.md.
];

const nextConfig: NextConfig = {
  // Enables `node server.js` in Docker (Vercel ignores this).
  output: 'standalone',

  env: {
    NEXT_PUBLIC_APP_VERSION: resolveBuildVersion(),
  },

  poweredByHeader: false,
  transpilePackages: ['lexisync', 'lexisync-react'],
  experimental: {
    // When the proxy runs, Next.js buffers the request body and by default cuts it at 10 MB.
    // Uploads promise up to 20 MB (file import, TM/glossary import) and the backup restore up to
    // 100 MB, so keep the buffer above 100 MB. Bodies over a route's own cap are still refused
    // by the route (413).
    proxyClientMaxBodySize: '110mb',
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
  async redirects() {
    return [
      { source: '/dashboard', destination: '/', permanent: false },
      { source: '/dashboard/projects/:path*', destination: '/projects/:path*', permanent: false },
      { source: '/dashboard/admin', destination: '/admin', permanent: false },
      { source: '/dashboard/settings', destination: '/settings', permanent: false },
      ...docsSiteRedirects(),
    ];
  },
  async headers() {
    return [
      // App + dashboard — apply full security header set.
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      // CDN host serves JSON for arbitrary consumers (curl, server-to-server).
      // Don't attach CSP / Permissions-Policy / HSTS — those headers don't break
      // JSON consumers but are noise; the matcher below skips them entirely on
      // cdn.lexisync.app via middleware.ts. Here we just don't add app-level
      // policies for /api/cdn/** or /cdn/** so reports stay clean.
      {
        source: '/cdn/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/api/cdn/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Cache-Control', value: 'public, max-age=300, s-maxage=3600' },
        ],
      },
    ];
  },
};

export default nextConfig;
