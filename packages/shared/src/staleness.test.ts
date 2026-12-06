import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { FeedHealth, MarketSession } from './market';
import { effectiveHealth, indexStatus } from './staleness';

const NOW = Date.parse('2026-12-01T06:00:00Z'); // 11:30 IST
const OPEN: MarketSession = { open: true, opensAt: NOW - 7_200_000, closesAt: NOW + 14_400_000 };
const LIMIT = 5_000;
const base = { now: NOW, session: OPEN, freshnessLimitMs: LIMIT, connectedAt: NOW - 60_000 };

describe('indexStatus', () => {
  it('is live within the limit and stale just past it', () => {
    expect(indexStatus({ ...base, lastExchangeTs: NOW - LIMIT })).toBe('live');
    expect(indexStatus({ ...base, lastExchangeTs: NOW - LIMIT - 1 })).toBe('stale');
  });

  it('is closed on a holiday and outside market hours, never stale', () => {
    const holiday: MarketSession = { open: false, reason: 'holiday' };
    expect(indexStatus({ ...base, session: holiday, lastExchangeTs: 1 })).toBe('closed');
    const evening = { ...base, now: OPEN.closesAt + 1, lastExchangeTs: OPEN.closesAt - 60_000 };
    expect(indexStatus(evening)).toBe('closed');
  });

  it('treats an unknown calendar as open, so old prices still warn', () => {
    const unknown: MarketSession = { open: false, reason: 'unknown' };
    expect(indexStatus({ ...base, session: unknown, lastExchangeTs: NOW - 60_000 })).toBe('stale');
  });

  it('treats an unknown calendar as closed outside 09:15 to 15:30 IST and at weekends', () => {
    const unknown: MarketSession = { open: false, reason: 'unknown' };
    const evening = Date.parse('2026-12-01T11:38:00Z'); // 17:08 IST, a Tuesday
    const saturday = Date.parse('2026-12-05T06:00:00Z'); // 11:30 IST
    for (const now of [evening, saturday]) {
      expect(indexStatus({ ...base, now, session: unknown, lastExchangeTs: NOW })).toBe('closed');
    }
  });

  it('waits for the first price for one limit after connecting, then goes stale', () => {
    expect(indexStatus({ ...base, connectedAt: NOW - 1_000, lastExchangeTs: null })).toBe(
      'waiting',
    );
    expect(indexStatus({ ...base, connectedAt: NOW - 10_000, lastExchangeTs: null })).toBe('stale');
    expect(indexStatus({ ...base, connectedAt: null, lastExchangeTs: null })).toBe('stale');
  });

  it('never calls a price older than the limit live (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3_600_000 }), (age) => {
        const status = indexStatus({ ...base, lastExchangeTs: NOW - age });
        return age > LIMIT ? status === 'stale' : status === 'live';
      }),
    );
  });
});

describe('effectiveHealth', () => {
  const health: FeedHealth = {
    provider: 'Test',
    connected: true,
    freshnessLimitMs: LIMIT,
    updatedAt: NOW,
    indexes: [
      { index: 'NIFTY', status: 'live', lastExchangeTs: NOW - 500 },
      { index: 'SENSEX', status: 'closed', lastExchangeTs: null },
    ],
  };

  it('keeps a fresh report as it is', () => {
    expect(effectiveHealth(health, NOW + 1_000)).toEqual(health);
  });

  it('turns live indexes stale when the feed stops reporting', () => {
    const later = effectiveHealth(health, NOW + 10_000);
    expect(later.connected).toBe(false);
    expect(later.indexes.map((i) => i.status)).toEqual(['stale', 'closed']);
  });

  it('calls a silent feed closed, not stale, outside the standard hours', () => {
    const evening = Date.parse('2026-12-01T11:38:00Z'); // 17:08 IST
    const later = effectiveHealth(health, evening);
    expect(later.connected).toBe(false);
    expect(later.indexes.map((i) => i.status)).toEqual(['closed', 'closed']);
  });
});
