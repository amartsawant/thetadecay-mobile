// When are prices stale? One set of rules for the feed (which writes feed health), the API and
// the browser (which re-check it, so a dead feed process still shows as stale).
// Staleness is measured against exchange timestamps, never against when a message arrived.
import type { FeedHealth, IndexFeedStatus, MarketSession } from './market';
import { knownSession, shutSinceReport } from './market-hours';

export type IndexStatusInput = {
  lastExchangeTs: number | null;
  now: number;
  session: MarketSession;
  freshnessLimitMs: number;
  /** When the feed connected; before the first price, allow one freshness limit of grace. */
  connectedAt: number | null;
};

export function indexStatus(input: IndexStatusInput): IndexFeedStatus {
  const { lastExchangeTs, now, freshnessLimitMs, connectedAt } = input;
  // An unknown calendar falls back to the standard hours: inside them it counts as open (better
  // a stale warning than a silent stale price), outside them as closed.
  const session = knownSession(input.session, now);
  if (!session.open) return 'closed';
  if (now < session.opensAt || now > session.closesAt) return 'closed';
  if (lastExchangeTs === null) {
    const grace = connectedAt !== null && now - connectedAt <= freshnessLimitMs;
    return grace ? 'waiting' : 'stale';
  }
  return now - lastExchangeTs > freshnessLimitMs ? 'stale' : 'live';
}

/**
 * Feed health as it stands now. The feed writes health once a second; if it stops writing
 * (the process died), every index that was live or waiting turns stale until its session's
 * closing time, and closed after it (a dead feed after 15:30 is not a stale market).
 */
export function effectiveHealth(health: FeedHealth, now: number): FeedHealth {
  const limit = health.freshnessLimitMs;
  const feedSilent = now - health.updatedAt > limit;
  return {
    ...health,
    connected: health.connected && !feedSilent,
    indexes: health.indexes.map((i) => {
      if (i.status === 'closed') return i;
      if (feedSilent && shutSinceReport(i, health.updatedAt, now)) {
        return { ...i, status: 'closed' };
      }
      const old = i.lastExchangeTs === null || now - i.lastExchangeTs > limit;
      if (i.status === 'live' && old) return { ...i, status: 'stale' };
      if (i.status === 'waiting' && feedSilent) return { ...i, status: 'stale' };
      return i;
    }),
  };
}

/** Valkey names shared by the feed (writer) and the API (reader). Nothing durable lives there. */
export const MARKET_KEYS = {
  quotesHash: 'md:quotes',
  quotesChannel: 'md:quotes',
  healthKey: 'md:health',
  healthChannel: 'md:health',
  /** Contracts held by running strategies, one field per shard: {"keys": [...], "at": ms}. */
  heldHash: 'md:held',
  /** Each index's open, high and low for its latest session, one field per spot key. */
  dayRangeHash: 'md:dayrange',
} as const;
