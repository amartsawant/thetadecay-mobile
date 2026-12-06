// The numbers on the results page, from the trades and the daily equity curve. Descriptive
// only: what happened in this period under the stated assumptions.
import type { BacktestFill, BacktestResult, BacktestSummary, BacktestTrade } from './types';

export function summarise(input: {
  trades: BacktestTrade[];
  fills: BacktestFill[];
  curve: Array<{ date: string; equityPaise: number }>;
  capitalPaise: number;
  chargesPaise: number;
  estimatedPrices: number;
  daysWithMissingPrices: number;
  refusedForCapital: number;
}): BacktestResult {
  const { trades, curve, capitalPaise } = input;
  // Win rate, average, best and worst count finished trades only; one still open at the end
  // of the period is listed, marked at the last close, but not counted.
  const done = trades.filter((t) => t.exitDate !== null);
  const nets = done.map((t) => t.netPaise);
  const wins = nets.filter((n) => n > 0).length;
  let peak = capitalPaise;
  let maxDrawdownPaise = 0;
  let maxDrawdownBps = 0;
  for (const point of curve) {
    peak = Math.max(peak, point.equityPaise);
    const drop = peak - point.equityPaise;
    if (drop > maxDrawdownPaise) {
      maxDrawdownPaise = drop;
      maxDrawdownBps = peak > 0 ? Math.round((drop * 10_000) / peak) : 0;
    }
  }
  const ending = curve.at(-1)?.equityPaise ?? capitalPaise;
  const summary: BacktestSummary = {
    firstDate: curve[0]?.date ?? null,
    lastDate: curve.at(-1)?.date ?? null,
    tradingDays: curve.length,
    startingCapitalPaise: capitalPaise,
    endingEquityPaise: ending,
    netPaise: ending - capitalPaise,
    chargesPaise: input.chargesPaise,
    trades: done.length,
    winningTrades: wins,
    winRateBps: done.length ? Math.round((wins * 10_000) / done.length) : 0,
    averageTradePaise: done.length ? Math.round(nets.reduce((a, b) => a + b, 0) / done.length) : 0,
    bestTradePaise: nets.length ? Math.max(...nets) : null,
    worstTradePaise: nets.length ? Math.min(...nets) : null,
    maxDrawdownPaise,
    maxDrawdownBps,
    adjustedTrades: trades.filter((t) => t.adjustments > 0).length,
    adjustments: trades.reduce((a, t) => a + t.adjustments, 0),
    estimatedPrices: input.estimatedPrices,
    daysWithMissingPrices: input.daysWithMissingPrices,
    refusedForCapital: input.refusedForCapital,
  };
  return { summary, trades, curve, fills: input.fills };
}
