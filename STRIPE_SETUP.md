# Stripe setup (LexiSync production)

Live app: **https://lexisync-six.vercel.app**

## Option A — Vercel Stripe integration (recommended)

1. Open (accept terms if prompted):  
   https://vercel.com/sander-posts-projects/~/integrations/accept-terms/stripe?source=cli  
2. Or run: `vercel integration add stripe --name lexisync-stripe -e production -e preview`
3. Vercel injects `STRIPE_SECRET_KEY` (and related) into the project.

Then run the setup script locally with the **same** secret key to create prices + webhook:

```bash
export STRIPE_SECRET_KEY=sk_...
export NEXT_PUBLIC_APP_URL=https://lexisync-six.vercel.app
npm run setup:stripe
```

Copy printed `STRIPE_PRICE_*` and `STRIPE_WEBHOOK_SECRET` into Vercel:

```bash
printf '%s' 'price_...' | vercel env add STRIPE_PRICE_PRO production --yes
printf '%s' 'price_...' | vercel env add STRIPE_PRICE_ENTERPRISE production --yes
printf '%s' 'whsec_...' | vercel env add STRIPE_WEBHOOK_SECRET production --yes --sensitive
```

Repeat for `preview` if needed. Redeploy production.

## Option B — Manual Stripe Dashboard

1. [Stripe Dashboard](https://dashboard.stripe.com) → Products → create **LexiSync Pro** (€29/mo) and **Enterprise** (€99/mo).
2. Developers → Webhooks → endpoint  
   `https://lexisync-six.vercel.app/api/webhooks/stripe`  
   Events: `checkout.session.completed`, `customer.subscription.*`, `invoice.paid`.
3. Settings → Customer portal → enable subscription management.
4. Add env vars on Vercel: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ENTERPRISE`.

## Verify

- Onboarding step 3 → **Free** continues without Stripe.
- **Pro** → redirects to Stripe Checkout → return to `/onboarding/4?checkout=success`.
- Dashboard → **Billing** → **Manage subscription** opens Stripe Customer Portal (paid orgs only).