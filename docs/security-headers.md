# Security headers

The app sets these headers on every response of the app host (not on the CDN host).

| Header | Value | Where |
| --- | --- | --- |
| Content-Security-Policy | enforcing, nonce per request, see below | pages (not /api/*), set in `proxy.ts` from `lib/csp.ts` |
| Strict-Transport-Security | `max-age=31536000; includeSubDomains; preload` | only when the request came in over https (directly or via `X-Forwarded-Proto: https`) |
| X-Content-Type-Options | `nosniff` | `next.config.ts` |
| Referrer-Policy | `strict-origin-when-cross-origin` | `next.config.ts` |
| X-Frame-Options | `DENY` | `next.config.ts` |
| Permissions-Policy | camera, microphone, geolocation, interest-cohort off | `next.config.ts` |

## Content-Security-Policy

```
default-src 'self'
script-src 'self' 'nonce-<per request>' 'strict-dynamic'
style-src 'self' 'unsafe-inline'
img-src 'self' data: https:
font-src 'self' data:
connect-src 'self' <origin of NEXT_PUBLIC_APP_URL> <origin of NEXT_PUBLIC_CDN_URL>
frame-src 'self'
frame-ancestors 'none'
object-src 'none'
form-action 'self'
base-uri 'self'
```

- **Scripts:** no `'unsafe-inline'`. Next.js puts the nonce on its own scripts because the
  policy is also set on the request in `proxy.ts`; `'strict-dynamic'` trusts the chunks those
  load. For this reason all pages are rendered per request (`await connection()` in the root layout);
  a prerendered page would have no nonce. In `next dev` the policy also allows `'unsafe-eval'` and
  `ws:` (React refresh, HMR).
- **Styles:** `'unsafe-inline'` stays. React `style` attributes and CodeMirror inject styles, and a
  nonce cannot cover style attributes.
- **connect-src and third parties (decided in P1-08):** the policy used to list
  `ai-gateway.vercel.sh`, `api.openai.com`, `*.openai.azure.com`, `*.s3.amazonaws.com` and
  `*.blob.vercel-storage.com`. P1-02 left the AI gateway entry for this change. None of them is
  called from the browser: AI requests, S3 and Vercel Blob storage are server-side. They are removed.
  The browser only talks to the app itself and, when set, the origins of `NEXT_PUBLIC_APP_URL` and
  `NEXT_PUBLIC_CDN_URL` (the translation CDN read by the app's own i18n).
- **Embedding:** nothing in the app is meant to be embedded, so `frame-ancestors 'none'` and
  `X-Frame-Options: DENY` apply everywhere. Screenshots served by the API set their own
  `Content-Security-Policy: default-src 'none'`.
- **API responses** (`/api/*`) get no CSP; they are not documents.

## Customising

If you add a front-end feature that fetches from another host in the browser, add its origin to the
`connectOrigins` list in `proxy.ts` (or extend `buildCsp` in `lib/csp.ts`) and keep the unit test
in `lib/csp.test.ts` in step. Violations show up in the browser console as "Refused to ...".

## Tests

- `lib/csp.test.ts`, `lib/proxy-security.test.ts`: the policy and the headers.
- `e2e/tests/csp.spec.ts`: headers and nonce on a real build.
- Every e2e test fails on a CSP violation in the browser console (`e2e/test.ts`).
