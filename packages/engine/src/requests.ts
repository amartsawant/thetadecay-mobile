// What the user asks for by hand: approve or skip a proposal, a manual adjustment, and the
// Needs-your-help choices. Pure, like evaluate().
//
// applyUserAction() only records the request (it has no prices). The next evaluate() carries
// it out with fresh prices, through the same guardrails, journal and order pipeline as a rule:
// - Approve re-checks every order's price against the price it was proposed at. A move beyond
//   APPROVALS.maxSlippageBps refuses the approval and lets the rule propose again at today's
//   prices. Stale prices make it wait. A proposal not answered in time is recorded as expired.
// - A manual adjustment uses the rule action menu (close, roll, hedge, exit all).
// - "Retry the missing legs" re-sends exactly the legs of the batch that could not finish.
import { APPROVALS } from '@optiq/config';
import type { ActionSpec } from '@optiq/shared';
import { transition } from './lifecycle';
import { decisionInputs, freshPrice, openPositions } from './market';
import { actionOrders } from './actions';
import { intentKey, lotsAfter } from './orders';
import { cloneState, raiseAlert } from './state';
import type { InFlight, InstanceState, Intent, MarketView, OrderRequest } from './types';

export type UserAction =
  | { kind: 'approve'; proposalKey: string }
  | { kind: 'skip'; proposalKey: string }
  | { kind: 'manual'; action: ActionSpec }
  | { kind: 'retry_missing' }
  | { kind: 'resume_as_is' }
  | { kind: 'retry_entry' };

export type ActionResult =
  { ok: true; state: InstanceState; intents: Intent[] } | { ok: false; reason: string };

const EMPTY_INPUTS = { spotPaise: null, pnlPaise: null, prices: {} };

/** Give a closed proposal's run back: nothing was executed. The rule stays disarmed. */
function returnRun(state: InstanceState, ruleId: string | undefined): void {
  const rs = ruleId ? state.rules[ruleId] : undefined;
  if (rs && rs.runs > 0) rs.runs -= 1;
}

function closeProposal(
  state: InstanceState,
  outcome: 'expired' | 'skipped' | 'refused',
  message: string,
  at: number,
): Intent[] {
  const p = state.inFlight;
  if (!p || p.kind !== 'propose') return [];
  state.inFlight = null;
  state.approvedKey = null;
  returnRun(state, p.ruleId);
  return [
    {
      kind: 'proposal_closed',
      key: `${p.key}:${outcome}`,
      ...(p.ruleId ? { ruleId: p.ruleId } : {}),
      outcome,
      message,
      inputs: { at, ...EMPTY_INPUTS },
    },
  ];
}

export function applyUserAction(
  input: InstanceState,
  action: UserAction,
  at: number,
): ActionResult {
  const state = cloneState(input);
  const p = state.inFlight;
  switch (action.kind) {
    case 'approve':
    case 'skip': {
      if (p?.kind !== 'propose' || p.key !== action.proposalKey) {
        return { ok: false, reason: 'no_such_proposal' };
      }
      if (action.kind === 'approve') {
        state.approvedKey = p.key;
        return { ok: true, state, intents: [] };
      }
      return { ok: true, state, intents: closeProposal(state, 'skipped', 'Skipped by you.', at) };
    }
    case 'manual': {
      if (state.status !== 'running' && state.status !== 'paused') {
        return { ok: false, reason: `not_allowed_from_${state.status}` };
      }
      if (p && p.kind !== 'propose') return { ok: false, reason: 'orders_in_flight' };
      const intents = closeProposal(state, 'skipped', 'Replaced by your manual adjustment.', at);
      state.manualRequest = action.action;
      return { ok: true, state, intents };
    }
    case 'retry_entry': {
      // The refusal only holds the next try back; clearing it lets the next tick try now.
      if (state.status !== 'ready')
        return { ok: false, reason: `not_allowed_from_${state.status}` };
      if (!state.entryRefused) return { ok: false, reason: 'nothing_to_retry' };
      state.entryRefused = null;
      return { ok: true, state, intents: [] };
    }
    case 'retry_missing':
    case 'resume_as_is': {
      const t = transition(state.status, 'resolve');
      if (!t.ok) return { ok: false, reason: `not_allowed_from_${state.status}` };
      if (action.kind === 'retry_missing' && !state.failedBatch?.orders.length) {
        return { ok: false, reason: 'nothing_to_retry' };
      }
      state.status = t.to;
      state.activeAlerts = [];
      if (action.kind === 'retry_missing') state.retryRequested = true;
      else state.failedBatch = null;
      return { ok: true, state, intents: [] };
    }
  }
}

/** An exit is starting: drop a waiting proposal and any request made by hand. */
export function closeForExit(state: InstanceState, market: MarketView): Intent[] {
  state.manualRequest = null;
  state.retryRequested = false;
  return closeProposal(
    state,
    'refused',
    'An exit rule took over, so this proposal was dropped.',
    market.now,
  );
}

/** Expire a proposal that has waited too long. Runs even while prices are stale. */
export function expireProposal(state: InstanceState, market: MarketView): Intent[] {
  const p = state.inFlight;
  if (p?.kind !== 'propose' || p.proposedAt === undefined) return [];
  if (market.now - p.proposedAt < APPROVALS.expiryMinutes * 60_000) return [];
  return closeProposal(
    state,
    'expired',
    `Not answered within ${APPROVALS.expiryMinutes} minutes, so nothing was done.`,
    market.now,
  );
}

/** Prices of each order now, for a proposal's guard. Missing (stale) prices are left out. */
export function orderPrices(
  orders: readonly OrderRequest[],
  market: MarketView,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of orders) {
    const price = freshPrice(market, o.instrumentKey);
    if (price !== undefined) out[o.instrumentKey] = price;
  }
  return out;
}

function movedTooFar(p: InFlight, market: MarketView): string | undefined {
  for (const leg of p.legs) {
    const then = p.proposedPrices?.[leg.order.instrumentKey];
    const now = freshPrice(market, leg.order.instrumentKey);
    if (then === undefined || now === undefined || then === 0) continue;
    if (Math.abs(now - then) * 10_000 > then * APPROVALS.maxSlippageBps) {
      return `Prices moved too far since the proposal (more than ${APPROVALS.maxSlippageBps / 100}%), so it was not sent. A new proposal follows if the rule still applies.`;
    }
  }
  return undefined;
}

/**
 * Carry out an approved proposal, a manual adjustment or a retry, if one is waiting. Prices
 * are already known to be fresh for held legs. Returns the intents, or [] with nothing to do.
 */
export function userRequests(state: InstanceState, market: MarketView, spot: number): Intent[] {
  const p = state.inFlight;
  if (p?.kind === 'propose' && state.approvedKey === p.key) {
    if (p.legs.some((l) => freshPrice(market, l.order.instrumentKey) === undefined)) return [];
    const moved = movedTooFar(p, market);
    if (moved) {
      const ruleId = p.ruleId;
      const intents = closeProposal(state, 'refused', moved, market.now);
      const rs = ruleId ? state.rules[ruleId] : undefined;
      // Let the rule look again straight away at today's prices.
      if (rs) {
        rs.armed = true;
        rs.lastFiredAt = null;
      }
      return intents;
    }
    state.approvedKey = null;
    p.kind = 'adjust';
    p.spotPaise = spot;
    return [
      {
        kind: 'adjust',
        key: p.key,
        ruleId: p.ruleId ?? 'approved',
        orders: p.legs.map((l) => l.order),
        inputs: decisionInputs(state, market),
        reason: `Approved by you: ${p.reason ?? 'adjustment'}`,
      },
    ];
  }
  if (p) return [];

  if (state.manualRequest) {
    const action = state.manualRequest;
    state.manualRequest = null;
    const key = intentKey(state, 'manual');
    const built = actionOrders(key, action, state, market, spot);
    if (!built) {
      return raiseAlert(
        state,
        market,
        'manual_not_possible',
        'That manual adjustment has nothing to do now (the leg is closed, or the roll lands on the same strike).',
      );
    }
    if (lotsAfter(state, built.orders) > state.config.maxLots) {
      return raiseAlert(
        state,
        market,
        'lot_cap',
        'Your manual adjustment would exceed the lot cap.',
      );
    }
    state.generations = built.generations;
    state.inFlight = batchOf('adjust', key, built.orders, spot, 'manual');
    return [
      {
        kind: 'adjust',
        key,
        ruleId: 'manual',
        orders: built.orders,
        inputs: decisionInputs(state, market),
        reason: 'Manual adjustment by you',
      },
    ];
  }

  if (state.retryRequested && state.failedBatch) {
    const failed = state.failedBatch;
    state.retryRequested = false;
    state.failedBatch = null;
    const open = new Set(openPositions(state).map((x) => x.positionId));
    const key = intentKey(state, 'retry');
    const orders = failed.orders
      .filter((o) => o.effect === 'open' || open.has(o.positionId))
      .map((o) => ({ ...o, legKey: `${o.legKey}:again${state.seq}` }));
    if (orders.length === 0) return [];
    const kind = failed.kind === 'propose' ? 'adjust' : failed.kind;
    state.inFlight = batchOf(kind, key, orders, spot, failed.ruleId);
    const inputs = decisionInputs(state, market);
    if (kind === 'enter') return [{ kind: 'enter', key, orders, inputs }];
    if (kind === 'exit') {
      const reason = failed.exitReason ?? 'user_stop';
      state.inFlight.exitReason = reason;
      return [{ kind: 'exit', key, reason, orders, inputs }];
    }
    return [
      {
        kind: 'adjust',
        key,
        ruleId: failed.ruleId ?? 'retry',
        orders,
        inputs,
        reason: 'Missing legs sent again by you',
      },
    ];
  }
  return [];
}

function batchOf(
  kind: InFlight['kind'],
  key: string,
  orders: OrderRequest[],
  spotPaise: number,
  ruleId?: string,
): InFlight {
  return {
    key,
    kind,
    ...(ruleId ? { ruleId } : {}),
    spotPaise,
    legs: orders.map((order) => ({ order, status: 'pending', retries: 0 })),
  };
}
