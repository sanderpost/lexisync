import { NextResponse } from 'next/server';
import {
  isLocalAuthEnabled,
  isPublicSignupEnabled,
  isBootstrapOpen,
} from '@/lib/local-auth';
import { isSelfHosted, defaultPlanId, forceProFeatures } from '@/lib/deploy-mode';
import { listConfiguredProviders } from '@/lib/oauth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const localAuth = isLocalAuthEnabled();
  const bootstrap = localAuth ? await isBootstrapOpen() : false;
  return NextResponse.json({
    localAuth,
    bootstrap,
    publicSignup: isPublicSignupEnabled(),
    oauthProviders: listConfiguredProviders(),
    selfHosted: isSelfHosted(),
    defaultPlan: defaultPlanId(),
    forcePro: forceProFeatures(),
  });
}
