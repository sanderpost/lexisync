# Remove Subscriptions / Stripe / Plans — Plan

Goal: eliminate all subscription/stripe/plan machinery; every org is Pro (full feature set); root page shows login immediately.

## Scope
- Remove Stripe integration: lib/stripe.ts, lib/billing.ts, lib/subscription.ts, API routes /api/stripe/*, /api/webhooks/stripe.
- Remove billing UI: /dashboard/billing page + billing-client; remove nav entry.
- Remove pricing page (redirect to /login or remove).
- Collapse plans: only 'pro'; remove 'free' plan and all free caps; defaultPlanId() always 'pro'; forceProFeatures() true.
- Remove SELF_HOST_DEFAULT_PLAN / DEFAULT_PLAN distinction; no env-based plan selection.
- Remove isPricingEnabled gating where it hides core features; keep only if needed for marketing (prefer remove).
- Root page (/) → immediate login (redirect or render login).
- Onboarding: drop plan selection; all new orgs Pro.
- Update tests (plans.test, deploy-mode.test, etc.) and remove stripe tests.

## Slices
1. Plans collapse + default pro (lib/plans.ts, lib/deploy-mode.ts, lib/features.ts)
2. Remove stripe/subscription/billing libs + routes
3. Remove billing/pricing pages + nav
4. Root → login
5. Onboarding cleanup
6. Tests + build

Execute sequentially, one bot at a time.
