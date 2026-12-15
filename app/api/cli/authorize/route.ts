import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import crypto from 'node:crypto';

type CodeRecord = {
  code: string;
  orgId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  expiresAt: number;
};

const STORE: Map<string, CodeRecord> = (globalThis as any).__lexisyncCliCodes || new Map();
(globalThis as any).__lexisyncCliCodes = STORE;

function cleanup() {
  const now = Date.now();
  for (const [k, v] of STORE) if (v.expiresAt < now) STORE.delete(k);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const redirectUri = searchParams.get('redirect_uri');
  const state = searchParams.get('state');
  const codeChallenge = searchParams.get('code_challenge');
  const method = searchParams.get('code_challenge_method') || 'S256';

  if (!redirectUri || !codeChallenge) {
    return NextResponse.json(
      { error: 'redirect_uri and code_challenge required' },
      { status: 400 },
    );
  }
  if (method !== 'S256') {
    return NextResponse.json({ error: 'code_challenge_method must be S256' }, { status: 400 });
  }

  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) {
    // A same-origin relative path: login only accepts those as returnTo.
    const u = new URL(req.url);
    const returnTo = u.pathname + u.search;
    return NextResponse.redirect(
      new URL(`/login?returnTo=${encodeURIComponent(returnTo)}`, req.url),
    );
  }

  cleanup();
  const code = crypto.randomBytes(32).toString('hex');
  STORE.set(code, {
    code,
    orgId: session.organizationId,
    userId: session.userId,
    redirectUri,
    codeChallenge,
    state: state || null,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  const url = new URL(redirectUri);
  url.searchParams.set('code', code);
  if (state) url.searchParams.set('state', state);
  return NextResponse.redirect(url);
}
