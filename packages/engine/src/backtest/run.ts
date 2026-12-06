// The backtest replay. Each trading day is one MarketView at the close, and the strategy is run
// through the exact evaluate() the live shards use, with the same fill, charge and margin
// functions. Pure: no clock, no randomness, no I/O. The caller feeds days oldest first, one at a
// time, so a long range never has to sit in memory; the same days always give the same result.
//
// Differences from live trading, all stated on the results page:
// - one check a day at the close (end-of-day data), so a move inside the day is not seen;
// - fills at the close (or the settlement price when the contract did not trade) plus slippage;
// - adjustment proposals are carried out at once (approval mode counts as approved);
// - each cycle that ends is followed by a fresh one, entered by the strategy's own entry rule;
// - an order batch that cannot finish closes the cycle at the next prices ("order_failed").
import type { StrategyDefinition } from '@optiq/shared';
import { applyCommand } from '../commands';
import { evaluate } from '../evaluate';
import { abandonBatch, applyLegResult, settleExpiry } from '../fills';
import { TERMINAL } from '../lifecycle';
import { openPositions, positionPnl, requiredPricesFresh } from '../market';
import { chargesFor } from '../paper/charges';
import { fillPrice } from '../paper/fill';
import { instanceMargin } from '../paper/margin';
import { simulatePositions } from '../orders';
import { newInstanceState } from '../state';
import type { InstanceState, Intent, OrderRequest } from '../types';
import { dayMarket, type DayMarket } from './market';
import { summarise } from './summary';
import type {
  BacktestDay,
  BacktestFill,
  BacktestResult,
  BacktestSettings,
  BacktestTrade,
} from './types';

type Batch = Extract<Intent, { kind: 'enter' | 'adjust' | 'exit' }>;

type Cycle = {
  number: number;
  state: InstanceState;
  entryDate: string | null;
  charges: number;
  adjustments: number;
  estimated: boolean;
  exitReason: string | null;
  orderFailed: boolean;
};

/** Evaluations per day at most: entry, then any exit or adjustment the same close allows. */
const PASSES_PER_DAY = 6;

export type Backtest = {
  step: (day: BacktestDay) => void;
  finish: () => BacktestResult;
};

/** The strategy with every adjustment rule switched off, for the "without adjustments" run. */
export function withoutAdjustments(def: StrategyDefinition): StrategyDefinition {
  return { ...def, adjustments: def.adjustments.map((r) => ({ ...r, enabled: false })) };
}

export function createBacktest(def: StrategyDefinition, settings: BacktestSettings): Backtest {
  // Each cycle that ends is followed by a fresh one already, so same-day re-entry is left to
  // that (an end-of-day re-entry would be at the same close anyway).
  const entry = Object.fromEntries(
    Object.entries(def.entry).filter(([k]) => k !== 'reEntry'),
  ) as StrategyDefinition['entry'];
  const base: StrategyDefinition = { ...def, entry };
  const runDef = settings.withAdjustments ? base : withoutAdjustments(base);
  const { model } = settings;
  const trades: BacktestTrade[] = [];
  const fills: BacktestFill[] = [];
  const curve: Array<{ date: string; equityPaise: number }> = [];
  const counts = { estimated: 0, missingDays: 0, refused: 0 };
  let closedRealised = 0;
  let totalCharges = 0;
  let cycles = 0;
  let cycle: Cycle | null = null;
  let lastDate: string | null = null;
  let lastMark = 0;

  function newCycle(): Cycle {
    cycles += 1;
    let state = newInstanceState(
      {
        instanceId: `backtest-${cycles}`,
        index: settings.index,
        mode: 'automatic',
        capitalPaise: settings.capitalPaise,
        maxLossPaise: settings.maxLossPaise,
        maxLots: settings.maxLots,
        lotMultiplier: settings.lots,
      },
      runDef,
    );
    for (const command of ['start', 'validated'] as const) {
      const r = applyCommand(state, command);
      if (r.ok) state = r.state;
    }
    return {
      number: cycles,
      state,
      entryDate: null,
      charges: 0,
      adjustments: 0,
      estimated: false,
      exitReason: null,
      orderFailed: false,
    };
  }

  function closeCycle(c: Cycle, exitDate: string | null, markPaise: number): void {
    if (c.entryDate === null) return;
    const realised = c.state.realisedPnlPaise;
    trades.push({
      cycle: c.number,
      entryDate: c.entryDate,
      exitDate,
      exitReason:
        exitDate === null
          ? 'period_end'
          : c.orderFailed
            ? 'order_failed'
            : (c.exitReason ?? 'expiry_settlement'),
      realisedPaise: realised,
      chargesPaise: c.charges,
      netPaise: realised - c.charges + markPaise,
      adjustments: c.adjustments,
      estimatedPrices: c.estimated,
    });
    if (exitDate !== null) closedRealised += realised;
  }

  /** The live shard's capital and margin check, against this backtest's own account. */
  function refusal(
    c: Cycle,
    orders: readonly OrderRequest[],
    dm: DayMarket,
    spot: number,
  ): string | undefined {
    const before = instanceMargin(c.state.positions, spot, model.margin);
    const after = instanceMargin(
      simulatePositions(c.state.positions, orders, dm.market.quotes),
      spot,
      model.margin,
    );
    const charges = orders.reduce((sum, o) => {
      const price = dm.market.quotes[o.instrumentKey]?.pricePaise ?? 0;
      const input = {
        side: o.side,
        pricePaise: price,
        quantity: o.quantity,
        exchange: settings.exchange,
      };
      return sum + chargesFor(input, model.charges).totalPaise;
    }, 0);
    if (after > settings.capitalPaise) return 'The margin needed is more than the capital set.';
    const available =
      settings.capitalPaise + closedRealised + c.state.realisedPnlPaise - totalCharges - before;
    if (after - before + charges > available) return 'Not enough capital.';
    return undefined;
  }

  function runBatch(c: Cycle, batch: Batch, dm: DayMarket, spot: number): void {
    if (batch.kind !== 'exit') {
      const refused = refusal(c, batch.orders, dm, spot);
      if (refused) {
        c.state = abandonBatch(c.state, dm.market.now, refused).state;
        counts.refused += 1;
        return;
      }
    }
    if (batch.kind === 'adjust') c.adjustments += 1;
    if (batch.kind === 'exit') c.exitReason = batch.reason;
    const queue = [...batch.orders];
    while (queue.length > 0) {
      const order = queue.shift();
      if (!order) break;
      const quote = dm.market.quotes[order.instrumentKey];
      const at = dm.market.now;
      if (!quote) {
        const r = applyLegResult(c.state, {
          legKey: order.legKey,
          at,
          outcome: 'rejected',
          reason: 'No price that day',
        });
        c.state = r.state;
        for (const i of r.intents) if (i.kind === 'retry_leg') queue.push(i.order);
        continue;
      }
      const tick = dm.ticks.get(order.instrumentKey) ?? 5;
      const priced = fillPrice(order.side, quote.pricePaise, tick, model.fill);
      const r = applyLegResult(c.state, {
        legKey: order.legKey,
        at,
        outcome: 'filled',
        pricePaise: priced.pricePaise,
      });
      c.state = r.state;
      if (!r.applied) continue;
      const input = {
        side: order.side,
        pricePaise: priced.pricePaise,
        quantity: order.quantity,
        exchange: settings.exchange,
      };
      const charge = chargesFor(input, model.charges).totalPaise;
      c.charges += charge;
      totalCharges += charge;
      const estimated = dm.estimated.has(order.instrumentKey);
      if (estimated) {
        c.estimated = true;
        counts.estimated += 1;
      }
      fills.push({
        cycle: c.number,
        date: dm.date,
        instrumentKey: order.instrumentKey,
        side: order.side,
        quantity: order.quantity,
        pricePaise: priced.pricePaise,
        chargesPaise: charge,
        estimated,
      });
    }
    if (batch.kind === 'enter' && c.state.entered && c.entryDate === null) {
      c.entryDate = dm.date;
    }
  }

  function step(day: BacktestDay): void {
    if (lastDate !== null && day.date <= lastDate) {
      throw new Error(`backtest days must be in order: ${day.date} after ${lastDate}`);
    }
    lastDate = day.date;
    const dm = dayMarket(day, settings.index);
    if (!cycle) cycle = newCycle();
    const c = cycle;

    for (let pass = 0; pass < PASSES_PER_DAY; pass++) {
      if (c.state.status === 'recovery_required') {
        // No one is there to choose, so the cycle closes everything at the next prices.
        const r = applyCommand(c.state, 'emergency_exit');
        if (r.ok) c.state = r.state;
        c.orderFailed = true;
      }
      const r = evaluate(runDef, c.state, dm.market);
      c.state = r.state;
      const batch = r.intents.find(
        (i): i is Batch => i.kind === 'enter' || i.kind === 'adjust' || i.kind === 'exit',
      );
      if (!batch) break;
      runBatch(c, batch, dm, day.spotClosePaise);
      if (TERMINAL.includes(c.state.status)) break;
    }

    const active = !TERMINAL.includes(c.state.status) && c.state.status !== 'ready';
    if (active && !requiredPricesFresh(c.state, dm.market)) counts.missingDays += 1;

    // Contracts expiring today (or earlier, if a day was missing) settle at intrinsic value.
    const due = [
      ...new Set(
        openPositions(c.state)
          .filter((p) => p.expiry <= day.date)
          .map((p) => p.expiry),
      ),
    ].sort();
    for (const expiry of due) {
      c.state = settleExpiry(c.state, expiry, day.spotClosePaise).state;
    }

    let mark = 0;
    for (const p of openPositions(c.state)) {
      const quote = dm.market.quotes[p.instrumentKey];
      if (!quote) continue;
      mark += positionPnl(p, quote.pricePaise);
      if (dm.estimated.has(p.instrumentKey)) counts.estimated += 1;
    }
    lastMark = mark;

    if (TERMINAL.includes(c.state.status)) {
      closeCycle(c, day.date, 0);
      cycle = null;
    }
    const realisedNow = closedRealised + (cycle ? cycle.state.realisedPnlPaise : 0);
    curve.push({
      date: day.date,
      equityPaise: settings.capitalPaise + realisedNow - totalCharges + mark,
    });
  }

  function finish(): BacktestResult {
    if (cycle) closeCycle(cycle, null, lastMark);
    return summarise({
      trades,
      fills,
      curve,
      capitalPaise: settings.capitalPaise,
      chargesPaise: totalCharges,
      estimatedPrices: counts.estimated,
      daysWithMissingPrices: counts.missingDays,
      refusedForCapital: counts.refused,
    });
  }

  return { step, finish };
}
