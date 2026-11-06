import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

const securityHeaders = [
  // Sensible defaults; CDN host stays untouched (see matcher below).
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  // HSTS only in production — Vercel already terminates TLS, so safe.
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' }]
    : []),
  // Permissions policy — disable APIs the SaaS doesn't need.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  // CSP report-only for now — flip to enforcing after we review Vercel logs.
  // 'unsafe-inline' on style-src is needed for Next.js inline styles & Tailwind.
  // 'unsafe-eval' on script-src is needed by Next.js dev runtime; we tighten in
  // production by omitting it from the script-src allowlist for prod builds.
  {
    key: 'Content-Security-Policy-Report-Only',
    value: [
      "default-src 'self'",
      isProd
        ? "script-src 'self' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://api.stripe.com https://*.s3.amazonaws.com https://*.blob.vercel-storage.com https://api.openai.com https://*.openai.azure.com https://ai-gateway.vercel.sh",
      "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
      "frame-ancestors 'none'",
      "form-action 'self' https://api.stripe.com",
      "base-uri 'self'",
      // report-uri omitted for now — add /api/csp-report when you start
      // actively triaging violations. Browsers still capture violations
      // in devtools without an explicit endpoint.
    ].join('; '),
  },
];

const nextConfig: NextConfig = {
  // Enables `node server.js` in Docker (Vercel ignores this).
  output: 'standalone',

  poweredByHeader: false,
  transpilePackages: ['lexisync', 'lexisync-react'],
  experimental: {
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
