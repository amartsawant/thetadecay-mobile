// Opens the phone's market data: the provider with the user's token from secure storage, or
// made-up demo data in demo mode when no token is connected. One live feed and one candle
// poller per open market; close() stops both and drops them.
import type { DataSource } from '@optiq/adapters';
import { DEMO } from '../app/config';
import { dataSourceFor } from '../data/source';
import { SECRET, type SecretStore } from '../native/secure';
import { indexedDbCache, memoryCache } from './cache';
import { createDemoSource } from './demo-source';
import { createLiveFeed, type LiveFeed } from './feed';
import { createMinuteCandles, type CandleEvents, type MinuteCandles } from './minute-candles';

export type Market = {
  source: DataSource;
  feed: LiveFeed;
  candles: MinuteCandles;
  demo: boolean;
  close: () => void;
};

export async function openMarket(
  store: SecretStore,
  candleEvents: CandleEvents,
): Promise<Market | null> {
  const token = await store.get(SECRET.dataToken);
  let source: DataSource;
  let demo = false;
  if (token) {
    source = dataSourceFor(
      token,
      typeof indexedDB === 'undefined' ? memoryCache() : indexedDbCache(),
    );
  } else if (DEMO) {
    source = createDemoSource();
    demo = true;
  } else {
    return null;
  }
  const feed = createLiveFeed(source);
  const candles = createMinuteCandles(source, candleEvents);
  return {
    source,
    feed,
    candles,
    demo,
    close: () => {
      feed.stop();
      candles.stop();
    },
  };
}
