import { getIronSession, SessionOptions } from 'iron-session';
import { cookies } from 'next/headers';

export interface SessionData {
  /** Authenticated user id (social login) */
  userId?: string;
  email?: string;
  name?: string;
  image?: string;
  /** Active organization context */
  organizationId?: string;
  isLoggedIn: boolean;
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

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}

export async function requireUserSession() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return null;
  return session;
}
