import { NextRequest, NextResponse } from 'next/server';
import { docsSiteUrl } from './lib/docs-redirects';
import { HSTS_VALUE, buildCsp, isHttps, newNonce, originOf } from './lib/csp';

/**
 * App host (not the CDN host): enforcing Content-Security-Policy with a per-request nonce (P1-08).
 * The policy goes on the request too, so Next.js puts the nonce on its own scripts, and the
 * nonce is available as x-nonce. API responses are not documents and get no CSP. HSTS is only
 * sent when the request came in over https.
 */
function withSecurityHeaders(req: NextRequest) {
  const nonce = newNonce();
  const csp = buildCsp({
    nonce,
    dev: process.env.NODE_ENV !== 'production',
    connectOrigins: [
      originOf(process.env.NEXT_PUBLIC_APP_URL),
      originOf(process.env.NEXT_PUBLIC_CDN_URL),
    ],
  });
  const isApi = req.nextUrl.pathname.startsWith('/api/');
  let res: NextResponse;
  if (isApi) {
    res = NextResponse.next();
  } else {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set('x-nonce', nonce);
    requestHeaders.set('content-security-policy', csp);
    res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set('Content-Security-Policy', csp);
  }
  if (isHttps(req.headers.get('x-forwarded-proto'), req.nextUrl.protocol)) {
    res.headers.set('Strict-Transport-Security', HSTS_VALUE);
  }
  return res;
}

/**
 * Host-based routing for cdn.lexisync.app (and cdn.* previews).
 *
 * Examples on cdn host:
 *   /{projectId}/{version}/{lng}/{ns}.json  → /cdn/...
 *   /{projectId}/{version}/languages        → /cdn/.../languages
 *   /{projectId}/_h/{hash}/{lng}/{ns}.json  → /cdn/.../_h/...
 */
export function proxy(req: NextRequest) {
  const host = (req.headers.get('host') || '').toLowerCase();
  const isCdnHost =
    host === 'cdn.lexisync.app' || host.startsWith('cdn.') || host.startsWith('cdn-');

  if (!isCdnHost) {
    return withSecurityHeaders(req);
  }

  const { pathname } = req.nextUrl;

  // Already rewritten
  if (pathname.startsWith('/cdn/') || pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  // Health
  if (pathname === '/' || pathname === '') {
    return NextResponse.json({
      service: 'lexisync-cdn',
      ok: true,
      docs: docsSiteUrl('/cdn'),
    });
  }

  // /{projectId}/immutable/{hash}/{lng}/{ns}.json
  const hashMatch = pathname.match(
    /^\/([^/]+)\/immutable\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.json)?\/?$/,
  );
  if (hashMatch) {
    const [, projectId, hash, lng, ns] = hashMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/immutable/${hash}/${lng}/${ns}`;
    return NextResponse.rewrite(url);
  }

  // VAR-03: /{projectId}/{version}/preview/variants/{variantSlug}/languages
  const previewVariantLangMatch = pathname.match(
    /^\/([^/]+)\/([^/]+)\/preview\/variants\/([^/]+)\/languages\/?$/,
  );
  if (previewVariantLangMatch) {
    const [, projectId, version, variantSlug] = previewVariantLangMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/preview/variants/${variantSlug}/languages`;
    return NextResponse.rewrite(url);
  }

  // VAR-03: /{projectId}/{version}/preview/variants/{variantSlug}/{lng}/{ns}.json
  const previewVariantMatch = pathname.match(
    /^\/([^/]+)\/([^/]+)\/preview\/variants\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.json)?\/?$/,
  );
  if (previewVariantMatch) {
    const [, projectId, version, variantSlug, lng, ns] = previewVariantMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/preview/variants/${variantSlug}/${lng}/${ns}`;
    return NextResponse.rewrite(url);
  }

  // SR-05: /{projectId}/{version}/preview/languages
  const previewLangMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/preview\/languages\/?$/);
  if (previewLangMatch) {
    const [, projectId, version] = previewLangMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/preview/languages`;
    return NextResponse.rewrite(url);
  }

  // SR-05: /{projectId}/{version}/preview/{lng}/{ns}.json
  const previewMatch = pathname.match(
    /^\/([^/]+)\/([^/]+)\/preview\/([^/]+)\/([^/]+?)(?:\.json)?\/?$/,
  );
  if (previewMatch) {
    const [, projectId, version, lng, ns] = previewMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/preview/${lng}/${ns}`;
    return NextResponse.rewrite(url);
  }

  // VAR-03: /{projectId}/{version}/variants/{variantSlug}/languages
  const variantLangMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/variants\/([^/]+)\/languages\/?$/);
  if (variantLangMatch) {
    const [, projectId, version, variantSlug] = variantLangMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/variants/${variantSlug}/languages`;
    return NextResponse.rewrite(url);
  }

  // VAR-03: /{projectId}/{version}/variants/{variantSlug}/{lng}/{ns}.json
  const variantSliceMatch = pathname.match(
    /^\/([^/]+)\/([^/]+)\/variants\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.json)?\/?$/,
  );
  if (variantSliceMatch) {
    const [, projectId, version, variantSlug, lng, ns] = variantSliceMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/variants/${variantSlug}/${lng}/${ns}`;
    return NextResponse.rewrite(url);
  }

  // /{projectId}/{version}/languages
  const langMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/languages\/?$/);
  if (langMatch) {
    const [, projectId, version] = langMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/languages`;
    return NextResponse.rewrite(url);
  }

  // /{projectId}/{version}/{lng}/{ns}.json
  const sliceMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.json)?\/?$/);
  if (sliceMatch) {
    const [, projectId, version, lng, ns] = sliceMatch;
    const url = req.nextUrl.clone();
    url.pathname = `/cdn/${projectId}/${version}/${lng}/${ns}`;
    return NextResponse.rewrite(url);
  }

  return NextResponse.json({ error: 'Not found', path: pathname }, { status: 404 });
}

export const config = {
  matcher: [
    /*
     * Only run on non-static paths; cdn host gets full path handling.
     * Also allow main host /cdn/* without interference.
     * The backup restore upload runs through the proxy too: next.config.ts raises
     * experimental.proxyClientMaxBodySize above the 100 MB restore cap, so the body is not cut.
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
