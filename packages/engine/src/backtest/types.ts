// Backtest inputs and results. Plain data, money in paise, dates as IST trading dates.
// A backtest day is what the history store holds for one index and trading day; the engine
// never reads the store itself, the caller hands it days one at a time.
import type { ChargeRates } from '../paper/charges';
import type { FillModel } from '../paper/fill';
import type { MarginRates } from '../paper/margin';

export type BacktestContract = {
  key: string;
  expiry: string;
  strikePaise: number;
  optionType: 'CE' | 'PE';
  /** Null when the contract did not trade that day; the settlement price stands in. */
  closePaise: number | null;
  settlePaise: number;
  lotSize: number;
  tickSizePaise: number;
};

export type BacktestDay = {
  date: string;
  spotClosePaise: number;
  contracts: readonly BacktestContract[];
};

export type BacktestSettings = {
  index: string;
  exchange: string;
  capitalPaise: number;
  /** Combined loss of one cycle, before charges, at which it closes everything. */
  maxLossPaise: number;
  /** The strategy's lots are multiplied by this. */
  lots: number;
  maxLots: number;
  /** False runs the same strategy with every adjustment rule switched off. */
  withAdjustments: boolean;
  model: { fill: FillModel; charges: ChargeRates; margin: MarginRates };
};

/** One cycle of the strategy: entry to exit (or still open when the period ended). */
export type BacktestTrade = {
  cycle: number;
  entryDate: string;
  exitDate: string | null;
  /** An exit reason, 'expiry_settlement', 'order_failed' or 'period_end' (still open). */
  exitReason: string;
  realisedPaise: number;
  chargesPaise: number;
  /** Realised minus charges; for a trade still open, its mark at the last close is included. */
  netPaise: number;
  adjustments: number;
  /** Some price it used was the settlement price of a contract that did not trade. */
  estimatedPrices: boolean;
};

export type BacktestSummary = {
  firstDate: string | null;
  lastDate: string | null;
  tradingDays: number;
  startingCapitalPaise: number;
  endingEquityPaise: number;
  netPaise: number;
  chargesPaise: number;
  trades: number;
  winningTrades: number;
  /** Winning trades per 10,000 trades (basis points), so it stays an integer. */
  winRateBps: number;
  averageTradePaise: number;
  bestTradePaise: number | null;
  worstTradePaise: number | null;
  /** Largest fall of daily closing equity from an earlier peak (a positive amount). */
  maxDrawdownPaise: number;
  /** The same fall as a share of that peak, in basis points. */
  maxDrawdownBps: number;
  adjustedTrades: number;
  adjustments: number;
  /** Fills and daily marks that used a settlement price instead of a traded close. */
  estimatedPrices: number;
  /** Days an open strategy could not act because a price it needed was missing. */
  daysWithMissingPrices: number;
  /** Entries or adjustments dropped because the capital or margin check failed. */
  refusedForCapital: number;
};

export type BacktestResult = {
  summary: BacktestSummary;
  trades: BacktestTrade[];
  /** Equity at each trading day's close, oldest first. */
  curve: Array<{ date: string; equityPaise: number }>;
  /** Every paper fill, in order, for the trade list and the parity test with live shards. */
  fills: BacktestFill[];
};

export type BacktestFill = {
  cycle: number;
  date: string;
  instrumentKey: string;
  side: 'buy' | 'sell';
  quantity: number;
  pricePaise: number;
  chargesPaise: number;
  estimated: boolean;
};
