import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { isAuthLang } from '@/lib/auth-i18n';

export const runtime = 'nodejs';

/**
 * PUT /api/account/locale { locale: 'en' | 'nl' }
 * Stores the language chosen with the language switcher for the signed-in user
 * (User.locale), so emails such as the password reset follow it.
 */
export async function PUT(req: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { locale?: unknown };
  const locale = typeof body.locale === 'string' ? body.locale.toLowerCase() : '';
  if (!isAuthLang(locale)) {
    return NextResponse.json({ error: 'unsupported_locale' }, { status: 400 });
  }
  await prisma.user.update({ where: { id: session.userId }, data: { locale } });
  return NextResponse.json({ ok: true, locale });
}
