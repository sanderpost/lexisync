#!/usr/bin/env node
/**
 * One-time Stripe setup for LexiSync production.
 * Requires STRIPE_SECRET_KEY in env (test or live).
 *
 * Creates Pro + Enterprise recurring prices, enables Customer Portal,
 * registers webhook for /api/webhooks/stripe, prints Vercel env commands.
 */
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY;
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(/\/$/, '');

if (!key) {
  console.error('Set STRIPE_SECRET_KEY (sk_test_... or sk_live_...)');
  process.exit(1);
}

const stripe = new Stripe(key, { apiVersion: '2025-02-24.acacia' });

async function findOrCreateProduct(name, description) {
  const existing = await stripe.products.search({ query: `name:'${name}'` });
  if (existing.data[0]) return existing.data[0];
  return stripe.products.create({ name, description });
}

async function findOrCreatePrice(productId, unitAmount, lookupKey) {
  const prices = await stripe.prices.list({ product: productId, active: true, limit: 20 });
  const match = prices.data.find((p) => p.lookup_key === lookupKey);
  if (match) return match;
  return stripe.prices.create({
    product: productId,
    currency: 'eur',
    unit_amount: unitAmount,
    recurring: { interval: 'month' },
    lookup_key: lookupKey,
  });
}

async function ensurePortal() {
  const configs = await stripe.billingPortal.configurations.list({ limit: 1 });
  if (configs.data.length) return configs.data[0];
  return stripe.billingPortal.configurations.create({
    business_profile: { headline: 'LexiSync billing' },
    features: {
      subscription_update: { enabled: true, default_allowed_updates: ['price'], proration_behavior: 'create_prorations' },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
    },
  });
}

async function ensureWebhook() {
  const endpoint = `${appUrl}/api/webhooks/stripe`;
  const list = await stripe.webhookEndpoints.list({ limit: 100 });
  const existing = list.data.find((w) => w.url === endpoint);
  if (existing) return existing;

  const events = [
    'checkout.session.completed',
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'invoice.paid',
  ];
  return stripe.webhookEndpoints.create({ url: endpoint, enabled_events: events });
}

async function main() {
  const proProduct = await findOrCreateProduct('LexiSync Pro', 'Pro plan — 10 projects, 10k keys');
  const entProduct = await findOrCreateProduct('LexiSync Enterprise', 'Enterprise plan — high limits');

  const proPrice = await findOrCreatePrice(proProduct.id, 2900, 'lexisync_pro_monthly');
  const entPrice = await findOrCreatePrice(entProduct.id, 9900, 'lexisync_enterprise_monthly');

  await ensurePortal();
  const webhook = await ensureWebhook();

  console.log('\n=== Add to Vercel (production + preview) ===\n');
  console.log(`STRIPE_SECRET_KEY=${key.slice(0, 12)}...`);
  console.log(`STRIPE_PRICE_PRO=${proPrice.id}`);
  console.log(`STRIPE_PRICE_ENTERPRISE=${entPrice.id}`);
  if (webhook.secret) {
    console.log(`STRIPE_WEBHOOK_SECRET=${webhook.secret}`);
    console.log('\n(Webhook secret only shown once on create — copy from Stripe Dashboard if missing.)');
  }
  console.log(`\nWebhook URL: ${appUrl}/api/webhooks/stripe`);
  console.log('\nThen: vercel redeploy <production-deployment-url>');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});