// Notification types and channels a user can turn on or off, which outbox events feed each
// type, the category each type belongs to, and the notifier's delivery limits. Categories and
// defaults follow the notifications plan the owner approved on 30 Nov 2026
// (notes/optiq_v1_notifications_plan.md); the delivery limits are still a PLACEHOLDER. The daily
// summary has a setting but is not sent yet (left for later, Phase 4 plan).

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_TYPES = [
  'approval_request',
  'rule_alert',
  'needs_help',
  'stale_prices',
  'approval_expired',
  'strategy_finished',
  'entry_window',
  'admin_notice',
  'daily_summary',
  'adjustment_done',
  'strategy_status',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_LABELS: Readonly<Record<NotificationType, string>> = {
  approval_request: 'An adjustment is waiting for your approval',
  rule_alert: 'One of your alert-only rules fired',
  needs_help: 'A strategy needs your help',
  stale_prices: 'Prices are stale and adjustments are paused',
  approval_expired: 'An adjustment you were asked about expired or was not sent',
  strategy_finished: 'A strategy finished on its own or could not start',
  entry_window: 'A strategy you asked to be reminded about can start',
  admin_notice: 'Optiq support changed one of your strategies, listings or profile',
  daily_summary: 'Daily summary after market close (not sent yet)',
  adjustment_done: 'An adjustment was made',
  strategy_status: 'A strategy started, or you stopped it',
};

/**
 * Action needed: you must do something, or adjustments are paused. Bell, push and email.
 * Update: worth knowing, nothing to do now. Bell only.
 * Activity: a record of what happened. The Activity list only; it arrives already read, so it
 * never adds to the bell's count.
 */
export const NOTIFICATION_CATEGORIES = ['action', 'update', 'activity'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABELS: Readonly<Record<NotificationCategory, string>> = {
  action: 'Action needed',
  update: 'Updates',
  activity: 'Activity',
};

export const NOTIFICATION_CATEGORY: Readonly<Record<NotificationType, NotificationCategory>> = {
  approval_request: 'action',
  rule_alert: 'action',
  needs_help: 'action',
  stale_prices: 'action',
  approval_expired: 'update',
  strategy_finished: 'update',
  entry_window: 'update',
  admin_notice: 'update',
  daily_summary: 'update',
  adjustment_done: 'activity',
  strategy_status: 'activity',
};

export function typesIn(category: NotificationCategory): NotificationType[] {
  return NOTIFICATION_TYPES.filter((t) => NOTIFICATION_CATEGORY[t] === category);
}

/** Critical types (Action needed) are never rate limited and show in the Needs-you list. */
export const CRITICAL_NOTIFICATIONS: readonly NotificationType[] = typesIn('action');

/**
 * Defaults by category: Action needed is on everywhere, the rest is in-app only. Two updates
 * keep email on: a reminder you asked for, and a change support made to your things.
 */
const DEFAULT_EMAIL_ON: readonly NotificationType[] = ['entry_window', 'admin_notice'];

export function defaultEnabled(type: NotificationType, channel: NotificationChannel): boolean {
  if (channel === 'in_app') return true;
  const category = NOTIFICATION_CATEGORY[type];
  if (category === 'action') return true;
  return channel === 'email' && DEFAULT_EMAIL_ON.includes(type);
}

/**
 * Types that fold into one item for the whole account rather than one per strategy, even when
 * already read: one feed outage is one alert, however many strategies it pauses.
 */
export const ACCOUNT_WIDE_NOTIFICATIONS: readonly NotificationType[] = ['stale_prices'];

/**
 * Which notification an outbox event becomes. Events not listed (a skipped proposal, which the
 * user did themselves, or alerts about a request the user just made) are journaled only.
 */
export const OUTBOX_NOTIFICATION: Readonly<Record<string, NotificationType>> = {
  'approval.requested': 'approval_request',
  'approval.expired': 'approval_expired',
  'approval.refused': 'approval_expired',
  'adjustment.done': 'adjustment_done',
  'alert.recovery_required': 'needs_help',
  'alert.prices_stale': 'stale_prices',
  'alert.exit_pending_stale': 'stale_prices',
  'alert.rule_alert': 'rule_alert',
  'alert.strike_unavailable': 'needs_help',
  'alert.insufficient_capital': 'needs_help',
  'status.running': 'strategy_status',
  'status.stopped': 'strategy_status',
  'status.completed': 'strategy_finished',
  'status.failed': 'strategy_finished',
  'reminder.entry_window': 'entry_window',
  // Phase 8: queued by the admin panel when an admin acts on a user's strategy or listing.
  'admin.strategy_action': 'admin_notice',
  'admin.listing_decided': 'admin_notice',
  // Phase 9: an admin hid or restored the user's public profile.
  'admin.profile_decided': 'admin_notice',
};

/** PLACEHOLDER delivery limits (not approved). */
export const NOTIFY = {
  status: 'unapproved',
  /** Same type for the same strategy within this window, while unread, folds into one. */
  collapseMinutes: 30,
  /** Non-critical email and push per user per hour; past it, in-app only. */
  perUserPerHour: 10,
  /** Delivery attempts before giving up, with backoff of 30 s doubling each time. */
  maxAttempts: 5,
  backoffBaseMs: 30_000,
  /** A delivery claimed by a process that died is picked up again after this long. */
  claimTimeoutMs: 5 * 60_000,
} as const;
