// Orders for one adjustment action, from the fixed menu. No prices here: the fill model prices
// each order later. Undefined when the action has nothing to do now (the leg is already closed,
// a strike is not listed, or every leg is already where the action would put it), so the rule
// does not fire. An action that cannot place every leg does nothing at all, never half.
import type { ActionSpec } from '@optiq/shared';
import { openPositions } from './market';
import { closeOrder, exitOrders, openOrder, type Gen } from './orders';
import { isMonthEnd, otmStepsOf, strikeAtSteps } from './strikes';
import { currentPosition } from './triggers';
import type { ExpiryListing, InstanceState, MarketView, OrderRequest, Position } from './types';

type Built = { orders: OrderRequest[]; generations: Gen };

/** Close a position and reopen the same leg at a new strike (and expiry). */
function move(
  key: string,
  gens: Gen,
  state: InstanceState,
  p: Position,
  listing: ExpiryListing,
  strikePaise: number,
  otmSteps: number,
): OrderRequest[] {
  return [
    closeOrder(key, p),
    openOrder(key, gens, state.config.index, {
      legId: p.legId,
      side: p.side,
      optionType: p.optionType,
      lots: p.lots,
      lotSize: listing.lotSize,
      expiry: listing.date,
      strikePaise,
      otmSteps,
    }),
  ];
}

/** The next listed expiry of the same kind: weekly to the next expiry, monthly to the next monthly. */
function nextExpiry(
  expiries: readonly ExpiryListing[],
  current: string,
): ExpiryListing | undefined {
  const at = expiries.findIndex((e) => e.date === current);
  const monthly = at >= 0 && isMonthEnd(expiries, at);
  return expiries.find((e, i) => e.date > current && (!monthly || isMonthEnd(expiries, i)));
}

export function actionOrders(
  key: string,
  action: ActionSpec,
  state: InstanceState,
  market: MarketView,
  spotPaise: number,
): Built | undefined {
  const gens = { ...state.generations };
  const done = (orders: OrderRequest[] | undefined): Built | undefined =>
    orders && orders.length > 0 ? { orders, generations: gens } : undefined;
  const listingOf = (date: string): ExpiryListing | undefined =>
    market.expiries.find((e) => e.date === date);
  const open = openPositions(state);
  const mult = state.config.lotMultiplier ?? 1;

  switch (action.kind) {
    case 'exit_all':
      return done(exitOrders(key, state));
    case 'close_leg': {
      const p = currentPosition(state, action.legId);
      return done(p ? [closeOrder(key, p)] : undefined);
    }
    case 'roll_leg': {
      const p = currentPosition(state, action.legId);
      const listing = p && listingOf(p.expiry);
      if (!p || !listing) return undefined;
      const strike = strikeAtSteps(listing.strikesPaise, spotPaise, p.otmSteps, p.optionType);
      if (strike === undefined || strike === p.strikePaise) return undefined;
      return done(move(key, gens, state, p, listing, strike, p.otmSteps));
    }
    case 'add_hedge': {
      // Buy the same type N listed strikes further out than the leg.
      const p = currentPosition(state, action.legId);
      const listing = p && listingOf(p.expiry);
      if (!p || !listing) return undefined;
      const hedge = wing(key, gens, state, p, listing, action.steps, action.lots * mult, 'H');
      return done(hedge ? [hedge] : undefined);
    }
    case 'recenter': {
      const orders: OrderRequest[] = [];
      for (const p of open) {
        const listing = listingOf(p.expiry);
        const strike =
          listing && strikeAtSteps(listing.strikesPaise, spotPaise, p.otmSteps, p.optionType);
        if (!listing || strike === undefined) return undefined;
        if (strike !== p.strikePaise) {
          orders.push(...move(key, gens, state, p, listing, strike, p.otmSteps));
        }
      }
      return done(orders);
    }
    case 'shift_sold': {
      const ref = state.referenceSpotPaise;
      const up =
        action.direction === 'with_move'
          ? ref === null || spotPaise === ref
            ? undefined
            : spotPaise > ref
          : action.direction === 'up';
      if (up === undefined) return undefined;
      const orders: OrderRequest[] = [];
      for (const p of open.filter((x) => x.side === 'sell')) {
        const listing = listingOf(p.expiry);
        const strikes = listing?.strikesPaise ?? [];
        const strike =
          strikes[strikes.indexOf(p.strikePaise) + (up ? action.steps : -action.steps)];
        if (!listing || strike === undefined) return undefined;
        const steps = otmStepsOf(strikes, strike, spotPaise, p.optionType);
        orders.push(...move(key, gens, state, p, listing, strike, steps));
      }
      return done(orders);
    }
    case 'add_wings': {
      const winged = new Set(open.map((p) => p.legId));
      const orders: OrderRequest[] = [];
      for (const p of open.filter((x) => x.side === 'sell')) {
        if (winged.has(`${p.legId}W`) || winged.has(`${p.legId}H`)) continue;
        const listing = listingOf(p.expiry);
        const w = listing && wing(key, gens, state, p, listing, action.steps, p.lots, 'W');
        if (!w) return undefined;
        orders.push(w);
      }
      return done(orders);
    }
    case 'scale': {
      const orders: OrderRequest[] = [];
      for (const p of open) {
        const lotSize = p.quantity / p.lots;
        const lots =
          action.direction === 'up' ? action.lots * mult : Math.min(action.lots * mult, p.lots);
        const order: OrderRequest = {
          ...closeOrder(key, p),
          quantity: lots * lotSize,
          lots,
        };
        orders.push(
          action.direction === 'up'
            ? { ...order, legKey: `${key}:${p.positionId}:add`, side: p.side, effect: 'open' }
            : order,
        );
      }
      return done(orders);
    }
    case 'roll_expiry': {
      const positions = action.legId
        ? [currentPosition(state, action.legId)].filter((p): p is Position => p !== undefined)
        : open;
      const orders: OrderRequest[] = [];
      for (const p of positions) {
        const next = nextExpiry(market.expiries, p.expiry);
        const strike =
          next && strikeAtSteps(next.strikesPaise, spotPaise, p.otmSteps, p.optionType);
        if (!next || strike === undefined) return undefined;
        orders.push(...move(key, gens, state, p, next, strike, p.otmSteps));
      }
      return done(orders);
    }
  }
}

/** A bought leg of the same type `steps` listed strikes further out than a position. */
function wing(
  key: string,
  gens: Gen,
  state: InstanceState,
  p: Position,
  listing: ExpiryListing,
  steps: number,
  lots: number,
  suffix: 'H' | 'W',
): OrderRequest | undefined {
  const strikes = listing.strikesPaise;
  const from = strikes.indexOf(p.strikePaise);
  const strike = strikes[p.optionType === 'CE' ? from + steps : from - steps];
  if (strike === undefined) return undefined;
  return openOrder(key, gens, state.config.index, {
    legId: `${p.legId}${suffix}`,
    side: 'buy',
    optionType: p.optionType,
    lots,
    lotSize: listing.lotSize,
    expiry: p.expiry,
    strikePaise: strike,
    otmSteps: p.otmSteps + steps,
  });
}
