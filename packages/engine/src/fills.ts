// Applying order results to the instance state, and the partial-fill policy.
//
// Partial-fill policy (approved Phase 3 plan): a rejected leg is retried once. If the retry is
// also rejected, every leg not yet filled is cancelled and the instance moves to Recovery
// required (shown as "Needs your help") with its open exposure. Nothing else happens on its
// own; risk exits still apply while it waits.
//
// Results are idempotent: a result for an unknown or already settled leg changes nothing, so a
// restart that replays a fill cannot apply it twice.
import { istDate } from '@optiq/shared';
import { positionPnl } from './market';
import { transition, type LifecycleCommand } from './lifecycle';
import { cloneState } from './state';
import type { InFlight, InstanceState, Intent, OrderRequest } from './types';

export const MAX_LEG_RETRIES = 1;

/** `at` is when the result happened (exchange or simulated time), for the journal. */
export type LegResult =
  | { legKey: string; at: number; outcome: 'filled'; pricePaise: number }
  | { legKey: string; at: number; outcome: 'rejected'; reason: string };

export type ApplyResult = { state: InstanceState; intents: Intent[]; applied: boolean };

function applyFill(state: InstanceState, order: OrderRequest, pricePaise: number): void {
  if (order.effect === 'open') {
    // Adding lots to an open position (scale up) keeps one position at the average price.
    const held = state.positions.find((x) => x.positionId === order.positionId && x.open);
    if (held) {
      const quantity = held.quantity + order.quantity;
      held.entryPricePaise = Math.round(
        (held.entryPricePaise * held.quantity + pricePaise * order.quantity) / quantity,
      );
      held.quantity = quantity;
      held.lots += order.lots;
      return;
    }
    state.positions.push({
      positionId: order.positionId,
      legId: order.legId,
      instrumentKey: order.instrumentKey,
      side: order.side,
      optionType: order.optionType,
      expiry: order.expiry,
      strikePaise: order.strikePaise,
      quantity: order.quantity,
      lots: order.lots,
      entryPricePaise: pricePaise,
      otmSteps: order.otmSteps,
      open: true,
    });
    return;
  }
  const p = state.positions.find((x) => x.positionId === order.positionId && x.open);
  if (!p) return;
  if (order.quantity < p.quantity) {
    // A partial close (scale down): realise that part, keep the rest open at the same price.
    state.realisedPnlPaise += positionPnl({ ...p, quantity: order.quantity }, pricePaise);
    p.quantity -= order.quantity;
    p.lots -= order.lots;
    return;
  }
  p.open = false;
  state.realisedPnlPaise += positionPnl(p, pricePaise);
}

function move(state: InstanceState, command: LifecycleCommand): void {
  const t = transition(state.status, command);
  if (t.ok) state.status = t.to;
}

function finishBatch(state: InstanceState, batch: InFlight, at: number, intents: Intent[]): void {
  state.inFlight = null;
  const allFilled = batch.legs.every((l) => l.status === 'filled');
  if (!allFilled) {
    // Keep what did not fill, so the user can choose to send exactly those legs again.
    state.failedBatch = {
      kind: batch.kind,
      ...(batch.ruleId ? { ruleId: batch.ruleId } : {}),
      ...(batch.exitReason ? { exitReason: batch.exitReason } : {}),
      orders: batch.legs.filter((l) => l.status !== 'filled').map((l) => l.order),
    };
    move(state, 'recovery');
    intents.push({
      kind: 'alert',
      key: `${batch.key}:recovery`,
      code: 'recovery_required',
      message: 'An order batch could not finish. Your help is needed; open positions are shown.',
      inputs: { at, spotPaise: batch.spotPaise, pnlPaise: null, prices: {} },
    });
    return;
  }
  state.activeAlerts = state.activeAlerts.filter((c) => c !== 'insufficient_capital');
  if (batch.kind === 'enter') {
    state.entered = true;
    state.entryRefused = null;
    state.referenceSpotPaise = batch.spotPaise;
    move(state, 'entered');
  } else if (batch.kind === 'adjust') {
    state.referenceSpotPaise = batch.spotPaise;
  } else if (batch.kind === 'exit') {
    // A per-leg exit leaves the other legs running.
    if (state.status !== 'stopping' && state.positions.some((p) => p.open)) return;
    if (batch.reEnter && state.status === 'running') {
      const date = istDate(at);
      const count = state.reEntries?.date === date ? state.reEntries.count : 0;
      state.reEntries = { date, count: count + 1 };
      state.entered = false;
      state.referenceSpotPaise = null;
      state.cycleBasePaise = state.realisedPnlPaise;
      state.peakPnlPaise = null;
      state.rules = {};
      move(state, 'reenter');
      return;
    }
    move(state, state.status === 'stopping' ? 'closed' : 'complete');
  }
}

/** Apply one leg's fill or rejection. Returns any retry or cancel intents it causes. */
export function applyLegResult(input: InstanceState, result: LegResult): ApplyResult {
  const batch = input.inFlight;
  const leg = batch?.legs.find((l) => l.order.legKey === result.legKey);
  if (!batch || !leg || leg.status !== 'pending' || batch.kind === 'propose') {
    return { state: input, intents: [], applied: false };
  }
  const state = cloneState(input);
  const b = state.inFlight as InFlight;
  const l = b.legs.find((x) => x.order.legKey === result.legKey);
  if (!l) return { state: input, intents: [], applied: false };
  const intents: Intent[] = [];

  if (result.outcome === 'filled') {
    l.status = 'filled';
    applyFill(state, l.order, result.pricePaise);
  } else if (l.retries < MAX_LEG_RETRIES) {
    l.retries += 1;
    l.order = { ...l.order, legKey: `${l.order.legKey}:retry${l.retries}` };
    intents.push({ kind: 'retry_leg', key: l.order.legKey, order: l.order });
  } else {
    l.status = 'failed';
    const rest = b.legs.filter((x) => x.status === 'pending');
    for (const x of rest) x.status = 'cancelled';
    if (rest.length > 0) {
      intents.push({
        kind: 'cancel_legs',
        key: `${b.key}:cancel`,
        legKeys: rest.map((x) => x.order.legKey),
      });
    }
  }

  if (b.legs.every((x) => x.status !== 'pending')) finishBatch(state, b, result.at, intents);
  return { state, intents, applied: true };
}

/**
 * Cash-settle every open leg of an expiry at intrinsic value against the closing spot, which
 * stands in for the exchange's settlement price. Returns the settlement price per position.
 */
export function settleExpiry(
  input: InstanceState,
  expiry: string,
  closingSpotPaise: number,
): { state: InstanceState; settled: Array<{ positionId: string; pricePaise: number }> } {
  const state = cloneState(input);
  const settled: Array<{ positionId: string; pricePaise: number }> = [];
  for (const p of state.positions) {
    if (!p.open || p.expiry !== expiry) continue;
    const intrinsic =
      p.optionType === 'CE'
        ? Math.max(0, closingSpotPaise - p.strikePaise)
        : Math.max(0, p.strikePaise - closingSpotPaise);
    p.open = false;
    state.realisedPnlPaise += positionPnl(p, intrinsic);
    settled.push({ positionId: p.positionId, pricePaise: intrinsic });
  }
  if (settled.length > 0 && state.positions.every((p) => !p.open)) {
    state.inFlight = null;
    move(state, state.status === 'stopping' ? 'closed' : 'complete');
  }
  return { state, settled };
}

/**
 * Drop a batch before any of its orders was sent, because the capital and margin check failed.
 * Nothing filled, so nothing is open from it. An entry stays Ready and is tried again on a
 * later evaluation; the alert is raised once while the shortfall lasts.
 */
export function abandonBatch(
  input: InstanceState,
  at: number,
  message: string,
): { state: InstanceState; intents: Intent[] } {
  const batch = input.inFlight;
  if (!batch || batch.legs.some((l) => l.status !== 'pending' || l.retries > 0)) {
    return { state: input, intents: [] };
  }
  const state = cloneState(input);
  state.inFlight = null;
  if (state.activeAlerts.includes('insufficient_capital')) return { state, intents: [] };
  state.activeAlerts.push('insufficient_capital');
  return {
    state,
    intents: [
      {
        kind: 'alert',
        key: `${batch.key}:capital`,
        code: 'insufficient_capital',
        message,
        inputs: { at, spotPaise: batch.spotPaise, pnlPaise: null, prices: {} },
      },
    ],
  };
}
