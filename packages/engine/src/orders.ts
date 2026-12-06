// Building paper order requests for entries and exits (adjustment actions: actions.ts). No prices here:
// the fill model prices each order later. Every leg order gets a deterministic idempotency key.
import { optionKey, type LegSpec } from '@optiq/shared';
import { openPositions } from './market';
import type { ResolvedLeg } from './strikes';
import type { InstanceState, OrderRequest, Position } from './types';

export function intentKey(state: InstanceState, kind: string, ruleId?: string): string {
  const base = `${state.config.instanceId}:${state.seq}:${kind}`;
  return ruleId ? `${base}:${ruleId}` : base;
}

export type Gen = Record<string, number>;

function nextPositionId(gens: Gen, legId: string): string {
  const n = (gens[legId] ?? 0) + 1;
  gens[legId] = n;
  return `${legId}#${n}`;
}

export function closeOrder(key: string, p: Position): OrderRequest {
  return {
    legKey: `${key}:${p.positionId}:close`,
    positionId: p.positionId,
    legId: p.legId,
    instrumentKey: p.instrumentKey,
    side: p.side === 'buy' ? 'sell' : 'buy',
    quantity: p.quantity,
    lots: p.lots,
    optionType: p.optionType,
    expiry: p.expiry,
    strikePaise: p.strikePaise,
    effect: 'close',
    otmSteps: p.otmSteps,
  };
}

export type OpenSpec = {
  legId: string;
  side: LegSpec['side'];
  optionType: 'CE' | 'PE';
  lots: number;
  lotSize: number;
  expiry: string;
  strikePaise: number;
  otmSteps: number;
};

export function openOrder(key: string, gens: Gen, index: string, o: OpenSpec): OrderRequest {
  const positionId = nextPositionId(gens, o.legId);
  return {
    legKey: `${key}:${positionId}:open`,
    positionId,
    legId: o.legId,
    instrumentKey: optionKey(index, o.expiry, o.strikePaise, o.optionType),
    side: o.side,
    quantity: o.lots * o.lotSize,
    lots: o.lots,
    optionType: o.optionType,
    expiry: o.expiry,
    strikePaise: o.strikePaise,
    effect: 'open',
    otmSteps: o.otmSteps,
  };
}

export function entryOrders(
  key: string,
  state: InstanceState,
  legs: ResolvedLeg[],
): {
  orders: OrderRequest[];
  generations: Gen;
} {
  const gens = { ...state.generations };
  const orders = legs.map((l) =>
    openOrder(key, gens, state.config.index, {
      legId: l.spec.id,
      side: l.spec.side,
      optionType: l.spec.optionType,
      lots: l.spec.lots * (state.config.lotMultiplier ?? 1),
      lotSize: l.expiry.lotSize,
      expiry: l.expiry.date,
      strikePaise: l.strikePaise,
      otmSteps: l.otmSteps,
    }),
  );
  return { orders, generations: gens };
}

export function exitOrders(key: string, state: InstanceState): OrderRequest[] {
  return openPositions(state).map((p) => closeOrder(key, p));
}

/** Lots held after these orders fill. */
export function lotsAfter(state: InstanceState, orders: readonly OrderRequest[]): number {
  let lots = openPositions(state).reduce((s, p) => s + p.lots, 0);
  for (const o of orders) lots += o.effect === 'open' ? o.lots : -o.lots;
  return lots;
}

/**
 * Positions as they would be if these orders filled at the current quotes, for the capital and
 * margin check: an open adds (to a held position, for a scale up), a close removes all or part.
 */
export function simulatePositions(
  positions: readonly Position[],
  orders: readonly OrderRequest[],
  quotes: Readonly<Record<string, { pricePaise: number }>>,
): Position[] {
  const out = positions.map((p) => ({ ...p }));
  for (const o of orders) {
    const held = out.find((x) => x.positionId === o.positionId && x.open);
    if (o.effect === 'close') {
      if (!held) continue;
      if (o.quantity < held.quantity) {
        held.quantity -= o.quantity;
        held.lots -= o.lots;
      } else held.open = false;
    } else if (held) {
      held.quantity += o.quantity;
      held.lots += o.lots;
    } else {
      out.push({ ...o, entryPricePaise: quotes[o.instrumentKey]?.pricePaise ?? 0, open: true });
    }
  }
  return out;
}
