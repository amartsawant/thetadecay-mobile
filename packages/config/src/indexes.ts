// Index profiles and market-data settings. Facts that belong to the exchange (lot size, strike
// step, expiry dates, tick size) are NOT here: they are read from the instrument master every
// day, because the exchanges revise them. A profile only says what Optiq supports and how.
// Index scope (owner decision, 28 Nov 2026): Nifty, Bank Nifty and Sensex first, then the rest.
// Adding an index is a new profile here plus the adapter's mapping, not new code.
import type { Exchange } from '@optiq/shared';

export type IndexProfile = {
  code: string;
  name: string;
  exchange: Exchange;
};

export const INDEX_PROFILES = [
  { code: 'NIFTY', name: 'Nifty 50', exchange: 'NSE' },
  { code: 'BANKNIFTY', name: 'Bank Nifty', exchange: 'NSE' },
  { code: 'SENSEX', name: 'Sensex', exchange: 'BSE' },
] as const satisfies readonly IndexProfile[];

export type SupportedIndex = (typeof INDEX_PROFILES)[number]['code'];

export function indexProfile(code: string): IndexProfile | undefined {
  return INDEX_PROFILES.find((p) => p.code === code);
}

/**
 * How the feed follows the market. PLACEHOLDERS marked `unapproved` until the owner signs them
 * off (the docs give a band of 10 to 20 strikes and the next one or two expiries).
 */
export const MARKET_DATA = {
  status: 'unapproved',
  /** A price older than this (by exchange time) while the market is open is stale. */
  freshnessLimitMs: 5_000,
  /**
   * An option leg's last traded price older than this (by exchange time) while the market is
   * open is stale. Options can go many seconds without a trade on a healthy feed, so they get
   * longer than the index. Approved by the owner, 2 Dec 2026 (docs/optiq_v1_decisions.md).
   */
  legFreshnessLimitMs: 120_000,
  /** Strikes either side of the at-the-money strike that the feed follows for each index. */
  bandStrikes: 15,
  /** Extra strikes beyond the band, so a fast move does not wait for a new subscription. */
  bandBuffer: 2,
  /** Strikes either side of the live strike that the Markets table shows (owner's ask). */
  shownStrikes: 5,
  /**
   * Strikes either side of the at-the-money strike that the feed also follows on every expiry a
   * waiting or running strategy needs (a monthly 45 days out, say), so it can enter and adjust.
   */
  neededStrikes: 40,
  /** How many of the nearest expiries the band covers. */
  nearExpiries: 2,
  /** The feed publishes each instrument at most once per this interval. */
  publishIntervalMs: 1_000,
} as const;
