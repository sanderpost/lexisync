/**
 * Runtime feature flags.
 * Pricing/Stripe UI is off until you enable FEATURE_PRICING=true (and set Stripe env).
 */
export function isPricingEnabled(): boolean {
  return false;
}

export function isPricingEnabledPublic(): boolean {
  return false;
}

export function usePricingEnabled(): boolean {
  return false;
}
