// The notification categories and defaults the owner approved on 30 Nov 2026.
import { describe, expect, it } from 'vitest';
import {
  CRITICAL_NOTIFICATIONS,
  NOTIFICATION_CHANNELS,
  OUTBOX_NOTIFICATION,
  defaultEnabled,
  typesIn,
} from './notifications';

describe('notification categories', () => {
  it('sorts each type into the approved category', () => {
    expect(typesIn('action')).toEqual([
      'approval_request',
      'rule_alert',
      'needs_help',
      'stale_prices',
    ]);
    expect(typesIn('update')).toEqual([
      'approval_expired',
      'strategy_finished',
      'entry_window',
      'admin_notice',
      'daily_summary',
    ]);
    expect(typesIn('activity')).toEqual(['adjustment_done', 'strategy_status']);
    expect(CRITICAL_NOTIFICATIONS).toEqual(typesIn('action'));
  });

  it('is on everywhere for Action needed and in-app only for the rest', () => {
    const on = (t: Parameters<typeof defaultEnabled>[0]) =>
      NOTIFICATION_CHANNELS.filter((c) => defaultEnabled(t, c));
    for (const t of typesIn('action')) expect(on(t), t).toEqual(['in_app', 'email', 'push']);
    for (const t of ['approval_expired', 'strategy_finished', 'daily_summary'] as const)
      expect(on(t), t).toEqual(['in_app']);
    expect(on('entry_window')).toEqual(['in_app', 'email']);
    expect(on('admin_notice')).toEqual(['in_app', 'email']);
    for (const t of typesIn('activity')) expect(on(t), t).toEqual(['in_app']);
  });

  it('files an alert-only rule as its own type, and splits started from finished', () => {
    expect(OUTBOX_NOTIFICATION['alert.rule_alert']).toBe('rule_alert');
    expect(OUTBOX_NOTIFICATION['status.running']).toBe('strategy_status');
    expect(OUTBOX_NOTIFICATION['status.stopped']).toBe('strategy_status');
    expect(OUTBOX_NOTIFICATION['status.completed']).toBe('strategy_finished');
    expect(OUTBOX_NOTIFICATION['status.failed']).toBe('strategy_finished');
  });
});
