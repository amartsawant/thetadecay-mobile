// Test helpers: a made-up index listing and a tiny paper "broker" that fills every order at
// the quoted price. For tests only; not exported from the package. Values are synthetic.
import { istInstant, optionKey, spotKey, type StrategyDefinition } from '@optiq/shared';
import { applyLegResult } from './fills';
import { applyCommand } from './commands';
import { evaluate } from './evaluate';
import { newInstanceState } from './state';
import type { BacktestDay } from './backtest/types';
import type { InstanceConfig, InstanceState, Intent, MarketView, Quote } from './types';

export const INDEX = 'TESTIDX';
export const STEP = 5_000; // 50 rupees between strikes
export const STRIKES = Array.from({ length: 81 }, (_, i) => 2_200_000 + i * STEP);
export const EXPIRIES = ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29'];
export const LOT = 50;

export function at(hhmm: string, date = '2026-12-01'): number {
  return istInstant(date, hhmm);
}

/** A rough option price: intrinsic value plus a time value that shrinks with distance. */
export function optionPrice(spot: number, strike: number, type: 'CE' | 'PE'): number {
  const intrinsic = Math.max(0, type === 'CE' ? spot - strike : strike - spot);
  const time = Math.max(500, 15_000 - Math.floor(Math.abs(spot - strike) / 5));
  return intrinsic + time;
}

export function market(
  spot: number,
  now: number,
  opts: { staleKeys?: string[]; open?: boolean } = {},
): MarketView {
  const quotes: Record<string, Quote> = {};
  const stale = new Set(opts.staleKeys ?? []);
  const ts = (key: string): number => (stale.has(key) ? now - 60_000 : now - 100);
  const sk = spotKey(INDEX);
  quotes[sk] = { pricePaise: spot, exchangeTs: ts(sk) };
  for (const expiry of EXPIRIES.slice(0, 2)) {
    for (const strike of STRIKES) {
      for (const type of ['CE', 'PE'] as const) {
        const key = optionKey(INDEX, expiry, strike, type);
        quotes[key] = { pricePaise: optionPrice(spot, strike, type), exchangeTs: ts(key) };
      }
    }
  }
  return {
    now,
    sessionOpen: opts.open ?? true,
    freshnessLimitMs: 5_000,
    spotKey: sk,
    expiries: EXPIRIES.map((date) => ({ date, lotSize: LOT, strikesPaise: STRIKES })),
    quotes,
  };
}

export function config(overrides: Partial<InstanceConfig> = {}): InstanceConfig {
  return {
    instanceId: 'inst-1',
    index: INDEX,
    mode: 'automatic',
    capitalPaise: 50_000_000,
    maxLossPaise: 5_000_000,
    maxLots: 10,
    ...overrides,
  };
}

/** A ready instance: validated and waiting for its entry time. */
export function readyState(
  def: StrategyDefinition,
  overrides: Partial<InstanceConfig> = {},
): InstanceState {
  let s = newInstanceState(config(overrides), def);
  for (const c of ['start', 'validated'] as const) {
    const r = applyCommand(s, c);
    if (!r.ok) throw new Error(`cannot ${c}`);
    s = r.state;
  }
  return s;
}

/**
 * One step as a shard would run it: evaluate, then fill every order at the quoted price
 * (or reject the legs named in `reject`). Bumps the journal sequence for each change.
 */
export function step(
  def: StrategyDefinition,
  state: InstanceState,
  m: MarketView,
  reject: ReadonlySet<string> = new Set(),
): { state: InstanceState; intents: Intent[] } {
  const r = evaluate(def, state, m);
  let s = r.state;
  const all: Intent[] = [...r.intents];
  const queue = r.intents.flatMap((i) =>
    i.kind === 'enter' || i.kind === 'adjust' || i.kind === 'exit' ? i.orders : [],
  );
  if (r.intents.length > 0) s = { ...s, seq: s.seq + 1 };
  while (queue.length > 0) {
    const order = queue.shift();
    if (!order) break;
    const price = m.quotes[order.instrumentKey]?.pricePaise ?? 0;
    const res = reject.has(order.legId)
      ? applyLegResult(s, { legKey: order.legKey, at: m.now, outcome: 'rejected', reason: 'test' })
      : applyLegResult(s, {
          legKey: order.legKey,
          at: m.now,
          outcome: 'filled',
          pricePaise: price,
        });
    s = res.applied ? { ...res.state, seq: res.state.seq + 1 } : res.state;
    for (const i of res.intents) {
      all.push(i);
      if (i.kind === 'retry_leg') queue.push(i.order);
    }
  }
  return { state: s, intents: all };
}

/**
 * Backtest days on the made-up index: every listed strike of every test expiry still to come,
 * priced with optionPrice() at that day's spot. `untraded` contracts get no close, only a
 * settlement price (the same value), as a day's file shows a contract that did not trade.
 */
export function backtestDays(
  path: ReadonlyArray<readonly [string, number]>,
  untraded: ReadonlySet<string> = new Set(),
): BacktestDay[] {
  return path.map(([date, spot]) => ({
    date,
    spotClosePaise: spot,
    contracts: EXPIRIES.filter((e) => e >= date).flatMap((expiry) =>
      STRIKES.flatMap((strike) =>
        (['CE', 'PE'] as const).map((type) => {
          const key = optionKey(INDEX, expiry, strike, type);
          const price = optionPrice(spot, strike, type);
          return {
            key,
            expiry,
            strikePaise: strike,
            optionType: type,
            closePaise: untraded.has(key) ? null : price,
            settlePaise: price,
            lotSize: LOT,
            tickSizePaise: 5,
          };
        }),
      ),
    ),
  }));
}
