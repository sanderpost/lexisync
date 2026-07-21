#!/usr/bin/env node
/**
 * One-time Stripe setup for LexiSync.
 * Requires STRIPE_SECRET_KEY in env (test or live).
 *
 * Creates Pro recurring price (€4.99), best-effort Customer Portal,
 * registers webhook for /api/webhooks/stripe, prints env values.
 */
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY;
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lexisync-six.vercel.app').replace(
  /\/$/,
  ''
);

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

async function findOrCreatePrice(productId, unitAmount, lookupKey, currency = 'eur') {
  const prices = await stripe.prices.list({ product: productId, active: true, limit: 50 });
  const match = prices.data.find(
    (p) => p.lookup_key === lookupKey || (p.unit_amount === unitAmount && p.currency === currency)
  );
  if (match) return match;
  try {
    return await stripe.prices.create({
      product: productId,
      currency,
      unit_amount: unitAmount,
      recurring: { interval: 'month' },
      lookup_key: lookupKey,
    });
  } catch (e) {
    // Sandbox from Vercel may only allow USD
    if (currency === 'eur') {
      console.warn('EUR price failed, retrying USD:', e.message);
      return findOrCreatePrice(productId, unitAmount, `${lookupKey}_usd`, 'usd');
    }
    throw e;
  }
}

async function ensurePortal(productId) {
  try {
    const configs = await stripe.billingPortal.configurations.list({ limit: 5 });
    if (configs.data.length) return configs.data[0];
    return await stripe.billingPortal.configurations.create({
      business_profile: { headline: 'LexiSync billing' },
      features: {
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price'],
          proration_behavior: 'create_prorations',
          products: [{ product: productId, prices: [] }],
        },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
        payment_method_update: { enabled: true },
        invoice_history: { enabled: true },
      },
    });
  } catch (e) {
    console.warn('Portal config skipped:', e.message);
    return null;
  }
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
    'invoice.payment_failed',
    'invoice.payment_action_required',
  ];
  return stripe.webhookEndpoints.create({ url: endpoint, enabled_events: events });
}

async function main() {
  const proProduct = await findOrCreateProduct(
    'LexiSync Pro',
    'Pro — 30k source words, 3M CDN downloads/mo, unlimited languages, AI translate'
  );

  // €4.99 = 499 cents
  const proPrice = await findOrCreatePrice(proProduct.id, 499, 'lexisync_pro_monthly_499', 'eur');

  await ensurePortal(proProduct.id);
  const webhook = await ensureWebhook();

  console.log('\n=== Stripe setup result ===\n');
  console.log(`PRODUCT_ID=${proProduct.id}`);
  console.log(`STRIPE_PRICE_PRO=${proPrice.id}`);
  console.log(`PRICE_AMOUNT=${proPrice.unit_amount} ${proPrice.currency}`);
  if (webhook.secret) {
    console.log(`STRIPE_WEBHOOK_SECRET=${webhook.secret}`);
  } else {
    console.log(`WEBHOOK_ID=${webhook.id}`);
    console.log('# Signing secret only shown on create — open Stripe Dashboard → Webhooks if missing');
  }
  console.log(`Webhook URL: ${appUrl}/api/webhooks/stripe`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
