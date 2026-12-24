import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

/**
 * UI-09: Organization API keys now live in the Org Settings layout as a section.
 * The old URL keeps its sign-in and two-factor setup redirects, then forwards there.
 */
export default async function OrgApiKeysPage() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect('/login?returnTo=/settings/api-keys');
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);
  redirect('/settings?section=api-keys');
}
