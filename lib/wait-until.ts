/**
 * Vercel `waitUntil` when available; otherwise fire-and-forget (Docker/Node).
 * Safe on Edge and Node (no sync require).
 */
export function waitUntil(promise: Promise<unknown>): void {
  void (async () => {
    try {
      if (process.env.VERCEL || process.env.NEXT_RUNTIME === 'edge') {
        const mod = await import('@vercel/functions');
        if (typeof mod.waitUntil === 'function') {
          mod.waitUntil(promise);
          return;
        }
      }
    } catch {
      /* fall through */
    }
    try {
      await promise;
    } catch {
      /* ignore background errors */
    }
  })();
}
