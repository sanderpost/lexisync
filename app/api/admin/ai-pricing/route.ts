import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import {
  DEFAULT_AI_PRICING,
  getAiPricing,
  parseAiPricing,
  setAiPricing,
  type AiPricingConfig,
} from '@/lib/ai-pricing';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pricing = await getAiPricing({ fresh: true });
  return NextResponse.json({ pricing, defaults: DEFAULT_AI_PRICING });
}

export async function PUT(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let body: Partial<AiPricingConfig>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  // Validate via parse (drops bad fields)
  const merged = parseAiPricing({ ...(await getAiPricing({ fresh: true })), ...body });
  if (merged.inputUsdPerMTok > 100 || merged.outputUsdPerMTok > 100) {
    return NextResponse.json(
      { error: 'Rates look unrealistic (> $100 / 1M tokens)' },
      { status: 400 },
    );
  }

  const pricing = await setAiPricing(merged, admin.id);
  try {
    await writeAuditLog({
      action: 'admin.ai_pricing.update',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: { pricing },
    });
  } catch {
    /* audit best-effort */
  }
  return NextResponse.json({ ok: true, pricing });
}
