/** Webhook event names (pure: shared by routes, the v1 API and the settings UI). */
export const WEBHOOK_EVENTS = ['publish', 'review', 'issue', 'job', 'comment'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export function isWebhookEvent(e: unknown): e is WebhookEvent {
  return (WEBHOOK_EVENTS as readonly unknown[]).includes(e);
}
