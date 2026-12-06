// Is the index price live, waiting, stale or closed right now? The shared rules (the same the
// engine's freshness checks follow) applied to the phone's live feed. Stale never acts: screens
// show it and strategies wait.
import { MARKET_DATA } from '@optiq/config';
import { indexStatus, istDate, standardSession, type IndexFeedStatus } from '@optiq/shared';
import type { FeedStats, LiveQuote } from './feed';

export function feedStatus(
  spot: LiveQuote | undefined,
  stats: Pick<FeedStats, 'connected' | 'connectedAt'>,
  now: number,
): IndexFeedStatus {
  return indexStatus({
    lastExchangeTs: spot?.exchangeTs ?? null,
    now,
    session: standardSession(istDate(now)),
    freshnessLimitMs: MARKET_DATA.freshnessLimitMs,
    connectedAt: stats.connected ? stats.connectedAt : null,
  });
}

export const STATUS_TEXT: Record<IndexFeedStatus, string> = {
  live: 'Live',
  waiting: 'Waiting for the first price',
  stale: 'Prices are late. Nothing will act on them.',
  closed: 'Market closed',
};
