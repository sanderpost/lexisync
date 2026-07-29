/**
 * Runtime feature flags.
 * Pricing/Stripe UI is off until you enable FEATURE_PRICING=true (and set Stripe env).
 */
export function isPricingEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_FEATURE_PRICING ?? process.env.FEATURE_PRICING ?? 'false';
  return v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'on';
}

/** Client-safe mirror — Next inlines NEXT_PUBLIC_* at build time. */
export function isPricingEnabledPublic(): boolean {
  const v = process.env.NEXT_PUBLIC_FEATURE_PRICING ?? 'false';
  return v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'on';
}

/** Client hook — reads the inlined env var, safe in client components. */
export function usePricingEnabled(): boolean {
  return isPricingEnabledPublic();
}
