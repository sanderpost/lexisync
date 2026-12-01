// Container healthcheck without curl: GET /api/health, exit 0 on HTTP 200.
const port = process.env.PORT || 3000;
fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(4000) })
  .then((r) => process.exit(r.ok ? 0 : 1))
  .catch(() => process.exit(1));
