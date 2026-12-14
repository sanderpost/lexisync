import { getIronSession, SessionOptions, type IronSession } from 'iron-session';
import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import { sessionInvalidated } from '@/lib/password-reset';

export interface SessionData {
  /** Authenticated user id (social login) */
  userId?: string;
  email?: string;
  name?: string;
  image?: string;
  /** Active organization context */
  organizationId?: string;
  isLoggedIn: boolean;
  /** P1-06: when this session was issued (ms); compared with User.sessionsValidAfter. */
  issuedAt?: number;
  /** CSRF/state for OAuth round-trip */
  oauthState?: string;
  oauthProvider?: string;
  oauthReturnTo?: string;
}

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
 * expires or is overwritten by a new login).
 */
async function rejectInvalidatedSession(session: IronSession<SessionData>) {
  if (!session.isLoggedIn || !session.userId) return;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { sessionsValidAfter: true },
  });
  // Unknown user, or a reset after this session was issued → logged out.
  if (!user || sessionInvalidated(user.sessionsValidAfter, session.issuedAt)) {
    session.isLoggedIn = false;
    session.userId = undefined;
    session.organizationId = undefined;
  }
}

export async function getSession() {
  const session = await getIronSession<SessionData>(await cookies(), sessionOptions);
  await rejectInvalidatedSession(session);
  return session;
}

export async function requireUserSession() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return null;
  return session;
}
