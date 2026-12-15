/**
 * P2-07: the notification event types, channels and the preference matrix. Pure (no database, no
 * mailer), so the settings page can import it in the browser.
 */
export const NOTIFICATION_TYPES = [
  'invite',
  'mention',
  'review_queue',
  'job_done',
  'publish_failed',
  'task_assigned',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Review-queue notification: the limit when a project has none of its own, and the allowed range. */
export const DEFAULT_REVIEW_QUEUE_THRESHOLD = 25;
export const MAX_REVIEW_QUEUE_THRESHOLD = 100000;

export const NOTIFICATION_CHANNELS = ['in_app', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export type NotificationParams = Record<string, string | number>;
export type PreferenceMatrix = Record<NotificationType, Record<NotificationChannel, boolean>>;

export function isNotificationType(v: unknown): v is NotificationType {
  return typeof v === 'string' && (NOTIFICATION_TYPES as readonly string[]).includes(v);
}

export function isNotificationChannel(v: unknown): v is NotificationChannel {
  return typeof v === 'string' && (NOTIFICATION_CHANNELS as readonly string[]).includes(v);
}

/** The matrix of a user: every type and channel, on unless the user switched it off. */
export function preferenceMatrix(
  overrides: { type: string; channel: string; enabled: boolean }[],
): PreferenceMatrix {
  const matrix = {} as PreferenceMatrix;
  for (const type of NOTIFICATION_TYPES) {
    matrix[type] = { in_app: true, email: true };
  }
  for (const o of overrides) {
    if (isNotificationType(o.type) && isNotificationChannel(o.channel)) {
      matrix[o.type][o.channel] = o.enabled;
    }
  }
  return matrix;
}
