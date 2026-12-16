import { getIronSession, SessionOptions, type IronSession } from 'iron-session';
import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import { sessionInvalidated } from '@/lib/password-reset';
import { safeReturnTo } from '@/lib/safe-return-to';

export interface SessionData {
  /** Authenticated user id (social login) */
  userId?: string;
  email?: string;
  name?: string;
  image?: string;
  /** Active organization context */
  organizationId?: string;
  isLoggedIn: boolean;
  /**
   * P1-09: random id issued on every login (and registration). Sessions are
   * stateless sealed cookies, so this id identifies one login; a new login
   * always gets a new id instead of continuing a pre-login session.
   */
  sessionId?: string;
  /** P1-06: when this session was issued (ms); compared with User.sessionsValidAfter. */
  issuedAt?: number;
  /** CSRF/state for OAuth round-trip */
  oauthState?: string;
  oauthProvider?: string;
  oauthReturnTo?: string;
  /**
   * P2-09: one-time OIDC values for the authorization-code round-trip.
   * The code verifier and nonce never leave this sealed cookie.
   */
  oidcNonce?: string;
  oidcCodeVerifier?: string;
  /**
   * P2-08: password or OAuth succeeded, but the user still has to enter a TOTP
   * or recovery code. This is not a logged-in session (isLoggedIn stays false).
   */
  totpUserId?: string;
  totpEmail?: string;
  totpName?: string;
  totpImage?: string;
  totpOrgId?: string;
  totpReturnTo?: string;
  totpExp?: number;
  totpProvider?: string;
}

const TOTP_CHALLENGE_MS = 5 * 60_000;

export const sessionOptions: SessionOptions = {
  password: process.env.SESSION_SECRET || 'complex_password_at_least_32_characters_long_dev_only',
  cookieName: 'lexisync_session',
  cookieOptions: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30,
  },
};

/** Call right before saving a session that logs a user in. */
export function stampSessionIssued(session: { issuedAt?: number }, now = Date.now()) {
  session.issuedAt = now;
}

/**
 * P1-06: a password reset sets User.sessionsValidAfter. Sessions issued before
 * that moment are treated as logged out (the cookie itself stays until it
 * expires or is overwritten by a new login). P2-01: a session whose organization the
 * user no longer belongs to moves to another membership, or is logged out.
 */
async function rejectInvalidatedSession(session: IronSession<SessionData>) {
  if (!session.isLoggedIn || !session.userId) return;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      sessionsValidAfter: true,
      memberships: { select: { organizationId: true }, orderBy: { createdAt: 'asc' } },
    },
  });
  // Unknown user, or a reset after this session was issued → logged out.
  if (!user || sessionInvalidated(user.sessionsValidAfter, session.issuedAt)) {
    session.isLoggedIn = false;
    session.userId = undefined;
    session.organizationId = undefined;
    return;
  }
  // P2-01: removed from the active organization → that session no longer works. Fall back to
  // another organization of the user, or log out when there is none.
  const orgId = session.organizationId;
  if (orgId && !user.memberships.some((m) => m.organizationId === orgId)) {
    const next = user.memberships[0]?.organizationId;
    if (next) {
      session.organizationId = next;
    } else {
      session.isLoggedIn = false;
      session.userId = undefined;
      session.organizationId = undefined;
    }
  }
}

export async function getSession() {
  const session = await getIronSession<SessionData>(await cookies(), sessionOptions);
  await rejectInvalidatedSession(session);
  return session;
}

export type LoginIdentity = {
  userId: string;
  email?: string;
  name?: string;
  image?: string;
  organizationId?: string;
};

/**
 * Start a fresh logged-in session: drop whatever the previous cookie held
 * (pre-login state, another account) and issue a new session id.
 */
export async function startLoginSession(identity: LoginIdentity) {
  const session = await getSession();
  // Clear previous contents without destroy(), which would also queue a
  // cookie-deletion header before the new cookie.
  for (const k of Object.keys(session)) {
    delete (session as unknown as Record<string, unknown>)[k];
  }
  session.sessionId = crypto.randomUUID();
  // P1-06: record when this session was issued (password-reset invalidation).
  stampSessionIssued(session);
  session.userId = identity.userId;
  session.email = identity.email;
  session.name = identity.name;
  session.image = identity.image;
  session.organizationId = identity.organizationId;
  session.isLoggedIn = true;
  await session.save();
  return session;
}

export async function requireUserSession() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return null;
  return session;
}

export type TotpChallenge = {
  userId: string;
  email?: string;
  name?: string;
  image?: string;
  organizationId?: string;
  returnTo: string;
  provider: string;
};

/** Remember who just passed the first factor. Does not log them in. */
export async function startTotpChallenge(
  identity: LoginIdentity & { returnTo: string; provider: string },
) {
  const session = await getSession();
  for (const k of Object.keys(session)) {
    delete (session as unknown as Record<string, unknown>)[k];
  }
  session.isLoggedIn = false;
  session.totpUserId = identity.userId;
  session.totpEmail = identity.email;
  session.totpName = identity.name;
  session.totpImage = identity.image;
  session.totpOrgId = identity.organizationId;
  session.totpReturnTo = safeReturnTo(identity.returnTo);
  session.totpExp = Date.now() + TOTP_CHALLENGE_MS;
  session.totpProvider = identity.provider;
  await session.save();
  return session;
}

/** The pending second factor, or null when there is none or it has expired. */
export async function readTotpChallenge(now = Date.now()): Promise<TotpChallenge | null> {
  const session = await getSession();
  if (session.isLoggedIn || !session.totpUserId || !session.totpExp || session.totpExp <= now) {
    return null;
  }
  return {
    userId: session.totpUserId,
    email: session.totpEmail,
    name: session.totpName,
    image: session.totpImage,
    organizationId: session.totpOrgId,
    returnTo: safeReturnTo(session.totpReturnTo),
    provider: session.totpProvider || 'local',
  };
}
