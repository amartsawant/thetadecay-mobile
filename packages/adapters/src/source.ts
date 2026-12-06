// The market data source the app talks to. Vendor-neutral: the app names indexes and its own
// instrument keys; each provider maps them to its own keys behind this interface.
import type { Candle, IndexCode, LiveConnection, LiveEvents, OptionContract } from './types';
import type { MasterSummary } from './upstox/master';

/** A parsed list plus how many rows failed and were skipped (never guessed). */
type Parsed<T> = Promise<T & { skipped: number }>;

export type DataSource = {
  displayName: string;
  /** One read-only call that proves the token works; returns the index's last price. */
  checkToken: (index: IndexCode) => Promise<{ spotPaise: number }>;
  lastPrices: (appKeys: readonly string[]) => Promise<Map<string, number>>;
  /** Today's contracts, all expiries. fromCache says whether today's cached list was used. */
  optionContracts: (
    index: IndexCode,
  ) => Parsed<{ contracts: OptionContract[]; fromCache: boolean }>;
  masterSummary: () => Promise<MasterSummary>;
  intradayCandles: (appKey: string) => Parsed<{ candles: Candle[] }>;
  historicalCandles: (appKey: string, from: string, to: string) => Parsed<{ candles: Candle[] }>;
  expiredExpiries: (index: IndexCode) => Promise<string[]>;
  expiredContracts: (index: IndexCode, expiry: string) => Parsed<{ contracts: OptionContract[] }>;
  expiredCandles: (appKey: string, from: string, to: string) => Parsed<{ candles: Candle[] }>;
  connectLive: (appKeys: readonly string[], events: LiveEvents) => Promise<LiveConnection>;
};
