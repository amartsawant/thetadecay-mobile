// evaluate(): the one decision function shared by live shards and backtests.
// Given the definition, the instance state and what the market looks like now, it returns the
// next state and the intents to carry out. No clock, randomness or I/O: the same input always
// gives the same output, which is what makes backtests mean something and restarts safe.
//
// Precedence in one evaluation: nothing outside the session; one order batch at a time; stale
// prices stop everything and alert; risk exits beat every rule; then at most one adjustment rule,
// the highest priority whose trigger has newly become true.
import { istDate, istTime, type StrategyDefinition } from '@optiq/shared';
import { checkTrigger } from './triggers';
import { conditionsMet, entryDue, entryRetryWaiting } from './entry';
import { dueExit, dueLegExits, RE_ENTRY_EXITS, trackTrailing } from './exits';
import { decisionInputs, freshPrice, openPositions, requiredPricesFresh } from './market';
import { actionOrders } from './actions';
import { closeOrder, entryOrders, exitOrders, intentKey, lotsAfter } from './orders';
import { clearAlert, cloneState, raiseAlert } from './state';
import { resolveLegs } from './strikes';
import { TERMINAL } from './lifecycle';
import { closeForExit, expireProposal, orderPrices, userRequests } from './requests';
import type {
  EvaluateResult,
  ExitReason,
  InstanceState,
  Intent,
  MarketView,
  OrderRequest,
} from './types';

function startBatch(
  state: InstanceState,
  kind: 'enter' | 'adjust' | 'exit' | 'propose',
  key: string,
  orders: OrderRequest[],
  spotPaise: number,
  extra: { ruleId?: string; exitReason?: ExitReason; reEnter?: boolean },
): void {
  state.inFlight = {
    key,
    kind,
    ...extra,
    spotPaise,
    legs: orders.map((order) => ({ order, status: 'pending', retries: 0 })),
  };
}

export function evaluate(
  def: StrategyDefinition,
  input: InstanceState,
  market: MarketView,
): EvaluateResult {
  const state = cloneState(input);
  const intents: Intent[] = [];
  const done = (): EvaluateResult => ({ state, intents });

  if (
    TERMINAL.includes(state.status) ||
    state.status === 'draft' ||
    state.status === 'validating'
  ) {
    return done();
  }
  if (!market.sessionOpen) {
    // Once the market shuts, the last session's prices count as current (owner decision,
    // 29 Nov 2026), so a stale-prices alert from the session no longer holds. An exit still
    // waiting keeps its own alert: it fills only when the market opens.
    clearAlert(state, 'prices_stale');
    return done();
  }
  // A proposal expires on time even while prices are stale: expired is never approved.
  intents.push(...expireProposal(state, market));
  // One batch at a time. A proposal waiting for approval has sent nothing, so exits may replace it.
  if (state.inFlight && state.inFlight.kind !== 'propose') return done();

  if (!requiredPricesFresh(state, market)) {
    const stopping = state.status === 'stopping';
    intents.push(
      ...raiseAlert(
        state,
        market,
        stopping ? 'exit_pending_stale' : 'prices_stale',
        stopping
          ? 'Exit pending: prices are stale. Orders will fill at the first fresh price.'
          : 'Prices are stale, so no rule will act until fresh prices arrive.',
      ),
    );
    return done();
  }
  clearAlert(state, 'prices_stale');
  clearAlert(state, 'exit_pending_stale');
  const spot = freshPrice(market, market.spotKey) ?? 0;

  if (state.status === 'stopping') {
    const key = intentKey(state, 'exit');
    const reason = state.stopReason ?? 'user_stop';
    const orders = exitOrders(key, state);
    if (orders.length > 0) {
      state.inFlight = null;
      startBatch(state, 'exit', key, orders, spot, { exitReason: reason });
      intents.push({ kind: 'exit', key, reason, orders, inputs: decisionInputs(state, market) });
    }
    return done();
  }

  if (state.status === 'ready') {
    if (state.entered || !entryDue(def, market)) return done();
    if (entryRetryWaiting(state.entryRefused, market.now)) return done();
    const resolved = resolveLegs(def.legs, market, state.config.index, spot);
    if (!resolved.ok) {
      const { legId, reason } = resolved.failure;
      intents.push(
        ...raiseAlert(
          state,
          market,
          'strike_unavailable',
          `Leg ${legId} cannot be placed: ${reason}.`,
        ),
      );
      return done();
    }
    clearAlert(state, 'strike_unavailable');
    const conditions = def.entry.conditions ?? [];
    if (!conditionsMet(conditions, resolved.legs, market, state.config.index, spot)) return done();
    const key = intentKey(state, 'enter');
    const { orders, generations } = entryOrders(key, state, resolved.legs);
    if (lotsAfter(state, orders) > state.config.maxLots) {
      intents.push(...raiseAlert(state, market, 'lot_cap', 'Entry would exceed the lot cap.'));
      return done();
    }
    state.generations = generations;
    startBatch(state, 'enter', key, orders, spot, {});
    intents.push({ kind: 'enter', key, orders, inputs: decisionInputs(state, market) });
    return done();
  }

  // running, paused or recovery_required, with positions.
  trackTrailing(def, state, market);
  const exit = dueExit(def, state, market, state.status !== 'running');
  if (exit) {
    const key = intentKey(state, 'exit');
    const orders = exitOrders(key, state);
    // An exit replaces a waiting proposal and any request; risk exits always win.
    intents.push(...closeForExit(state, market));
    state.inFlight = null;
    const reEnter = reEnters(def, state, market, exit);
    startBatch(state, 'exit', key, orders, spot, {
      exitReason: exit,
      ...(reEnter ? { reEnter } : {}),
    });
    intents.push({
      kind: 'exit',
      key,
      reason: exit,
      orders,
      inputs: decisionInputs(state, market),
    });
    return done();
  }
  const legExit = dueLegExits(def, state, market, state.status !== 'running');
  if (legExit) {
    const key = intentKey(state, 'exit');
    const orders = legExit.positions.map((p) => closeOrder(key, p));
    intents.push(...closeForExit(state, market));
    state.inFlight = null;
    startBatch(state, 'exit', key, orders, spot, { exitReason: legExit.reason });
    intents.push({
      kind: 'exit',
      key,
      reason: legExit.reason,
      orders,
      inputs: decisionInputs(state, market),
    });
    return done();
  }
  if (state.status === 'running' || state.status === 'paused') {
    const asked = userRequests(state, market, spot);
    intents.push(...asked);
    if (asked.some((i) => i.kind !== 'proposal_closed' && i.kind !== 'alert')) return done();
  }
  if (state.status !== 'running' || state.inFlight) return done();
  if (openPositions(state).length === 0) return done();

  intents.push(...adjustments(def, state, market, spot));
  return done();
}

/** Does this exit lead to a same-day re-entry under the definition's limit? */
function reEnters(
  def: StrategyDefinition,
  state: InstanceState,
  market: MarketView,
  exit: ExitReason,
): boolean {
  const limit = def.entry.reEntry?.maxPerDay;
  if (!limit || state.status !== 'running' || !RE_ENTRY_EXITS.includes(exit)) return false;
  if (def.exits.timeExit && istTime(market.now) >= def.exits.timeExit) return false;
  const today = istDate(market.now);
  const used = state.reEntries?.date === today ? state.reEntries.count : 0;
  return used < limit;
}

function adjustments(
  def: StrategyDefinition,
  state: InstanceState,
  market: MarketView,
  spot: number,
): Intent[] {
  const rules = [...def.adjustments]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);
  // First pass: re-arm every rule whose condition is false, so each crossing fires once.
  const checks = rules.map((rule) => {
    const check = checkTrigger(rule.trigger, state, market);
    const rs = state.rules[rule.id] ?? {
      runs: 0,
      lastFiredAt: null,
      armed: true,
      firedAtRefPaise: null,
    };
    if (!check.met) rs.armed = true;
    // Spot moves are measured from the reference, so a new reference is a new crossing.
    if (rule.trigger.kind === 'spot_move' && rs.firedAtRefPaise !== state.referenceSpotPaise) {
      rs.armed = true;
    }
    state.rules[rule.id] = rs;
    return { rule, check, rs };
  });

  for (const { rule, check, rs } of checks) {
    if (!check.met || !rs.armed || rs.runs >= rule.maxRuns) continue;
    if (rs.lastFiredAt !== null && market.now - rs.lastFiredAt < rule.cooldownMinutes * 60_000) {
      continue;
    }
    const mode = state.config.mode;
    const kind = mode === 'approval' ? 'propose' : 'adjust';
    // A proposal also carries its time: a refused one can be followed by a fresh proposal in
    // the same evaluation, and the two must never share a key.
    const key = intentKey(state, kind, rule.id) + (kind === 'propose' ? `@${market.now}` : '');
    const built = actionOrders(key, rule.action, state, market, spot);
    if (!built) continue;
    rs.armed = false;
    if (lotsAfter(state, built.orders) > state.config.maxLots) {
      return raiseAlert(state, market, 'lot_cap', `Rule ${rule.name} would exceed the lot cap.`);
    }
    rs.runs += 1;
    rs.lastFiredAt = market.now;
    rs.firedAtRefPaise = state.referenceSpotPaise;
    const inputs = decisionInputs(state, market);
    const reason = `${rule.name}: ${check.reason}`;
    if (mode === 'alert') {
      return [
        {
          kind: 'alert',
          key: intentKey(state, 'alert', rule.id),
          code: 'rule_alert',
          message: reason,
          inputs,
          ruleId: rule.id,
        },
      ];
    }
    state.generations = built.generations;
    startBatch(state, kind, key, built.orders, spot, { ruleId: rule.id });
    if (kind === 'propose' && state.inFlight) {
      state.inFlight.proposedAt = market.now;
      state.inFlight.reason = reason;
      state.inFlight.proposedPrices = orderPrices(built.orders, market);
    }
    return [{ kind, key, ruleId: rule.id, orders: built.orders, inputs, reason }];
  }
  return [];
}
