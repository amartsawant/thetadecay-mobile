// One step of one run at a minute close: ask the engine what to do, record the decision, then
// carry out the order batch one leg at a time, each leg its own recorded change. Ported from
// the web app's strategy shard (execute.ts) with the database replaced by the phone's record
// outbox; the rules are the same.
//
// A leg never fills twice: a leg key already filled is recovered, not filled again. A leg fills
// at the minute's close through the paper fill model; with no fresh price it waits. An entry or
// adjustment leg that waits too long is rejected, which starts the engine's partial-fill policy
// (retry once, then "Needs your help"). Exit legs never time out.
import { FUNDS, indexProfile } from '@optiq/config';
import {
  abandonBatch,
  applyLegResult,
  chargesFor,
  evaluate,
  fillLines,
  fillPrice,
  freeFundPaise,
  freshPrice,
  fundNeedPaise,
  instanceMargin,
  simulatePositions,
  type Intent,
  type LegResult,
  type MarketView,
  type OrderRequest,
} from '@optiq/engine';
import type { MarketBook } from './book';
import { lifecycleNotices, noticesFor } from './notify';
import {
  accountMarginInUse,
  commit,
  marginInUse,
  type Change,
  type Fund,
  type LoadedRun,
  type Recorder,
} from './store';

export type StepContext = {
  book: MarketBook;
  fund: Fund;
  record: Recorder;
  /** When each batch started waiting, for the pending-leg timeout. In memory only. */
  waitingSince: Map<string, number>;
};

/** Placeholder, unapproved (as in the web app): how long an entry or adjustment leg may wait. */
export const PENDING_LEG_TIMEOUT_MS = 60_000;

async function save(
  ctx: StepContext,
  run: LoadedRun,
  next: LoadedRun['state'],
  change: Change,
  at: number,
): Promise<LoadedRun> {
  const notify = [...(change.notify ?? []), ...lifecycleNotices(run.id, run.state, next)];
  return commit(
    ctx.record,
    ctx.fund,
    run,
    next,
    { ...change, ...(notify.length ? { notify } : {}) },
    at,
  );
}

function retriesAndCancels(
  intents: readonly Intent[],
  batchKey: string,
): Pick<Change, 'newOrders' | 'orderStatus'> {
  const retries = intents.flatMap((i) => (i.kind === 'retry_leg' ? [i.order] : []));
  const cancelled = intents.flatMap((i) => (i.kind === 'cancel_legs' ? i.legKeys : []));
  return {
    ...(retries.length ? { newOrders: { intentKey: batchKey, orders: retries } } : {}),
    orderStatus: cancelled.map((legKey) => ({ legKey, status: 'cancelled' as const })),
  };
}

const exchangeOf = (index: string): 'NSE' | 'BSE' => indexProfile(index)?.exchange ?? 'NSE';

type Refusal = { reason: string; neededPaise: number; limitPaise: number };

/** The main-fund check, run before any entry or adjustment order is sent. */
function affordable(
  ctx: StepContext,
  run: LoadedRun,
  orders: OrderRequest[],
  m: MarketView,
  entry: boolean,
): Refusal | undefined {
  const spot = ctx.book.quote(m.spotKey)?.pricePaise ?? 0;
  const before = marginInUse(ctx.fund, run.id);
  const after = instanceMargin(
    simulatePositions(run.state.positions, orders, m.quotes),
    spot,
    run.model.margin,
  );
  const charges = orders.reduce((sum, o) => {
    const price = m.quotes[o.instrumentKey]?.pricePaise ?? 0;
    return (
      sum +
      chargesFor(
        { side: o.side, pricePaise: price, quantity: o.quantity, exchange: exchangeOf(run.index) },
        run.model.charges,
      ).totalPaise
    );
  }, 0);
  const need = fundNeedPaise({
    entry,
    marginBeforePaise: before,
    marginAfterPaise: after,
    chargesPaise: charges,
    bufferBps: FUNDS.marginBufferBps,
  });
  const others = accountMarginInUse(ctx.fund) - before;
  const free = freeFundPaise(ctx.fund.totalPaise, others, FUNDS.marginBufferBps);
  if (need <= free) return undefined;
  return {
    reason: entry
      ? `Not enough free money in your paper fund for the margin, a ${FUNDS.marginBufferBps / 100}% buffer and charges. Use fewer lots or stop another running strategy.`
      : 'Not enough free money in your paper fund for this adjustment. Stop another running strategy.',
    neededPaise: need,
    limitPaise: Math.max(0, free),
  };
}

export async function stepRun(ctx: StepContext, run: LoadedRun, m: MarketView): Promise<LoadedRun> {
  if (run.state.inFlight && run.state.inFlight.kind !== 'propose') return fillPending(ctx, run, m);

  const r = evaluate(run.def, run.state, m);
  if (r.intents.length === 0) {
    // Latches and cleared alerts still change state; keep the record current.
    if (JSON.stringify(r.state) === JSON.stringify(run.state)) return run;
    return save(ctx, run, r.state, { events: [] }, m.now);
  }
  const batch = r.intents.find(
    (i) => i.kind === 'enter' || i.kind === 'adjust' || i.kind === 'exit',
  );
  if (batch && batch.kind !== 'exit') {
    const refused = affordable(ctx, run, batch.orders, m, batch.kind === 'enter');
    if (refused) {
      const a = abandonBatch(r.state, m.now, refused.reason);
      // A refused entry waits a few minutes before it is tried again.
      if (batch.kind === 'enter') a.state.entryRefused = { at: m.now, ...refused };
      const events = [
        { type: batch.kind, payload: batch },
        { type: 'batch_refused', payload: { key: batch.key, ...refused } },
      ];
      return save(ctx, run, a.state, { events, notify: noticesFor(a.intents) }, m.now);
    }
  }
  const change: Change = {
    events: r.intents.map((i) => ({ type: i.kind, payload: i })),
    notify: noticesFor(r.intents),
    ...(batch ? { newOrders: { intentKey: batch.key, orders: batch.orders } } : {}),
  };
  const next = await save(ctx, run, r.state, change, m.now);
  if (batch) ctx.waitingSince.set(batch.key, m.now);
  return batch ? fillPending(ctx, next, m) : next;
}

export async function fillPending(
  ctx: StepContext,
  start: LoadedRun,
  m: MarketView,
): Promise<LoadedRun> {
  let run = start;
  for (;;) {
    const batch = run.state.inFlight;
    const leg = batch?.legs.find((l) => l.status === 'pending');
    if (!batch || !leg) {
      if (batch) ctx.waitingSince.delete(batch.key);
      return run;
    }
    const order = leg.order;
    const already = ctx.fund.fills.get(order.legKey);
    let result: LegResult;
    let change: Change;
    if (already !== undefined) {
      result = { legKey: order.legKey, at: m.now, outcome: 'filled', pricePaise: already };
      change = { events: [{ type: 'fill_recovered', payload: { legKey: order.legKey } }] };
    } else {
      const reference = freshPrice(m, order.instrumentKey);
      if (!ctx.waitingSince.has(batch.key)) ctx.waitingSince.set(batch.key, m.now);
      const waited = m.now - (ctx.waitingSince.get(batch.key) ?? m.now);
      if (reference === undefined && (batch.kind === 'exit' || waited < PENDING_LEG_TIMEOUT_MS)) {
        return run;
      }
      if (reference === undefined) {
        const reason = 'No fresh price in time';
        result = { legKey: order.legKey, at: m.now, outcome: 'rejected', reason };
        change = {
          events: [{ type: 'leg_rejected', payload: { legKey: order.legKey, reason } }],
          orderStatus: [{ legKey: order.legKey, status: 'rejected', reason }],
        };
      } else {
        const tick = ctx.book.instrument(order.instrumentKey)?.tickSizePaise ?? 5;
        const priced = fillPrice(order.side, reference, tick, run.model.fill);
        result = {
          legKey: order.legKey,
          at: m.now,
          outcome: 'filled',
          pricePaise: priced.pricePaise,
        };
        change = fillChange(ctx, run, order, priced, reference, m);
      }
    }
    const res = applyLegResult(run.state, result);
    const extra = retriesAndCancels(res.intents, batch.key);
    change = {
      ...change,
      events: [...change.events, ...res.intents.map((i) => ({ type: i.kind, payload: i }))],
      orderStatus: [...(change.orderStatus ?? []), ...(extra.orderStatus ?? [])],
      notify: noticesFor(res.intents),
      ...(extra.newOrders ? { newOrders: extra.newOrders } : {}),
    };
    run = await save(ctx, run, res.state, change, m.now);
  }
}

function fillChange(
  ctx: StepContext,
  run: LoadedRun,
  order: OrderRequest,
  priced: { pricePaise: number; slippagePaise: number },
  reference: number,
  m: MarketView,
): Change {
  const charges = chargesFor(
    {
      side: order.side,
      pricePaise: priced.pricePaise,
      quantity: order.quantity,
      exchange: exchangeOf(run.index),
    },
    run.model.charges,
  );
  const after = applyLegResult(run.state, {
    legKey: order.legKey,
    at: m.now,
    outcome: 'filled',
    pricePaise: priced.pricePaise,
  }).state;
  const spot = ctx.book.quote(m.spotKey)?.pricePaise ?? run.state.inFlight?.spotPaise ?? 0;
  return {
    events: [
      {
        type: 'fill',
        payload: {
          legKey: order.legKey,
          ...priced,
          referencePricePaise: reference,
          charges,
          // The figures this fill used, so it can be checked later.
          model: { version: run.model.version, overrides: run.model.overrides },
        },
      },
    ],
    orderStatus: [{ legKey: order.legKey, status: 'filled' }],
    fill: {
      legKey: order.legKey,
      pricePaise: priced.pricePaise,
      referencePricePaise: reference,
      slippagePaise: priced.slippagePaise,
      quantity: order.quantity,
      charges: charges as unknown as Record<string, number>,
      modelVersion: run.model.version,
      priceExchangeTs: m.quotes[order.instrumentKey]?.exchangeTs ?? m.now,
    },
    ledger: fillLines({
      legKey: order.legKey,
      kind: 'realised_pnl',
      realisedPnlPaise: after.realisedPnlPaise - run.state.realisedPnlPaise,
      chargesPaise: charges.totalPaise,
      marginBeforePaise: marginInUse(ctx.fund, run.id),
      marginAfterPaise: instanceMargin(after.positions, spot, run.model.margin),
      label: `${order.side} ${order.quantity} ${order.instrumentKey}`,
    }),
  };
}
