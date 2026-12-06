// Plain-English sentences for a strategy definition, shown on the library, start and running
// screens. Pure and shared, so every screen describes a strategy the same way. Describes what
// the rules do; never what they achieve.
import type {
  ActionSpec,
  AmountSpec,
  AdjustmentRule,
  EntryCondition,
  ExpirySelector,
  LegSpec,
  StrategyDefinition,
  TriggerSpec,
} from './definition';

const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;
const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const delta = (bps: number): string => (bps / 10_000).toFixed(2);
const typeName = (t: 'CE' | 'PE'): string => (t === 'CE' ? 'call' : 'put');

export function describeExpiry(e: ExpirySelector): string {
  switch (e.kind) {
    case 'nearest_weekly':
      return 'nearest weekly expiry';
    case 'next_weekly':
      return 'next weekly expiry';
    case 'monthly':
      return 'nearest monthly expiry';
    case 'nth':
      return `expiry number ${e.n}`;
    case 'monthly_dte':
      return `monthly expiry ${e.minDays} to ${e.maxDays} days away${
        e.ifNoneFits === 'nearest' ? ', or the nearest monthly if none is' : ''
      }`;
  }
}

/** Where a leg's strike sits, in words: "at the money", "8 strikes beyond leg CE". */
export function describeStrike(leg: LegSpec): string {
  const s = leg.strike;
  return s.method === 'atm'
    ? s.otmSteps === 0
      ? 'at the money'
      : s.otmSteps > 0
        ? `${s.otmSteps} strikes out of the money`
        : `${-s.otmSteps} strikes in the money`
    : s.method === 'otm_pct'
      ? `about ${pct(s.bps)} out of the money`
      : s.method === 'fixed'
        ? `strike ${rupees(s.strikePaise)}`
        : s.method === 'target_delta'
          ? `the strike nearest ${delta(s.deltaBps)} delta`
          : s.method === 'target_premium'
            ? `the strike priced nearest ${rupees(s.premiumPaise)}`
            : `${s.steps} strikes beyond leg ${s.legId}`;
}

export function describeLeg(leg: LegSpec, lotMultiplier = 1): string {
  const strike = describeStrike(leg);
  const lots = leg.lots * lotMultiplier;
  const verb = leg.side === 'buy' ? 'Buy' : 'Sell';
  return `${verb} ${lots} lot${lots === 1 ? '' : 's'} ${typeName(leg.optionType)}, ${strike}, ${describeExpiry(leg.expiry)}`;
}

export function describeAmount(a: AmountSpec, side: 'loss' | 'profit'): string {
  if (a.kind === 'paise') return `${side} of ${rupees(a.paise)}`;
  return `${side} of ${pct(a.bps)} of the entry premium`;
}

export function describeEntry(def: StrategyDefinition): string {
  const d = def.entry.days;
  const when =
    d?.kind === 'weekdays'
      ? ` on ${d.weekdays.join(', ')}`
      : d?.kind === 'days_to_expiry'
        ? `, ${d.min} to ${d.max} days before expiry`
        : ' on the first trading day';
  const conditions = (def.entry.conditions ?? []).map(describeCondition);
  const cond = conditions.length ? `, if ${conditions.join(' and ')}` : '';
  const again = def.entry.reEntry
    ? ` After a stop loss, target or trailing stop, enter again the same day, up to ${def.entry.reEntry.maxPerDay} time${def.entry.reEntry.maxPerDay === 1 ? '' : 's'}.`
    : '';
  return `Enter at ${def.entry.time} IST${when}${cond}.${again}`;
}

export function describeCondition(c: EntryCondition): string {
  switch (c.kind) {
    case 'spot_level':
      return `the index is ${c.op} ${rupees(c.paise)}`;
    case 'premium_level':
      return `the net premium is ${c.op} ${rupees(c.paise)}`;
    case 'iv_level':
      return `the at-the-money IV (estimate) is ${c.op} ${pct(c.ivBps)}`;
  }
}

export function describeExits(def: StrategyDefinition): string[] {
  const x = def.exits;
  const out = [`Stop loss: ${describeAmount(x.stopLoss, 'loss')}.`];
  if (x.profitTarget) out.push(`Profit target: ${describeAmount(x.profitTarget, 'profit')}.`);
  if (x.timeExit) out.push(`Close everything at ${x.timeExit} IST.`);
  if (x.expirySquareOff) out.push(`Square off at ${x.expirySquareOff} IST on expiry day.`);
  if (x.daysToExpiryExit) {
    const { days, time } = x.daysToExpiryExit;
    out.push(
      days === 1
        ? `Close everything at ${time} IST the day before expiry.`
        : `Close everything at ${time} IST once expiry is ${days} days away or less.`,
    );
  }
  if (x.trailingStop) {
    out.push(
      `Trailing stop: once there is a ${describeAmount(x.trailingStop.activateAt, 'profit')}, close everything if it falls back by ${describeAmount(x.trailingStop.trail, 'profit').replace(/^profit of /, '')}.`,
    );
  }
  for (const l of x.legExits ?? []) {
    const parts = [
      l.stopLossBps ? `stop loss at a loss of ${pct(l.stopLossBps)}` : '',
      l.targetBps ? `target at a profit of ${pct(l.targetBps)}` : '',
    ].filter(Boolean);
    if (parts.length) out.push(`Leg ${l.legId}: ${parts.join(', ')} of its entry premium.`);
  }
  return out;
}

export function describeTrigger(t: TriggerSpec): string {
  switch (t.kind) {
    case 'spot_move': {
      const dist =
        t.distance.unit === 'steps' ? `${t.distance.steps} strikes` : pct(t.distance.bps);
      const dir = t.direction === 'either' ? 'up or down' : t.direction;
      return `the index moves ${dir} ${dist} from the reference`;
    }
    case 'spot_near_short_strike':
      return `the index comes within ${t.steps} strikes of a sold strike`;
    case 'premium_multiple':
      return `leg ${t.legId}'s premium reaches ${Number((t.multiplePct / 100).toFixed(2))}x its entry price`;
    case 'combined_pnl':
      return t.when === 'loss_at_least'
        ? `the combined loss reaches ${rupees(t.paise)}`
        : `the combined profit reaches ${rupees(t.paise)}`;
    case 'time_of_day':
      return `it is ${t.time} IST`;
    case 'net_delta': {
      const lim = delta(t.deltaBps);
      return t.direction === 'up'
        ? `the net delta rises to +${lim} or more`
        : t.direction === 'down'
          ? `the net delta falls to -${lim} or less`
          : `the net delta moves beyond ±${lim}`;
    }
  }
}

export function describeAction(a: ActionSpec): string {
  switch (a.kind) {
    case 'close_leg':
      return `close leg ${a.legId}`;
    case 'roll_leg':
      return `roll leg ${a.legId} to the same distance from the new at-the-money strike`;
    case 'add_hedge':
      return `buy ${a.lots} lot${a.lots === 1 ? '' : 's'} ${a.steps} strikes beyond leg ${a.legId} as a hedge`;
    case 'exit_all':
      return 'close every leg';
    case 'recenter':
      return 'close every leg and reopen it the same distance from the new at-the-money strike';
    case 'shift_sold': {
      const dir = a.direction === 'with_move' ? 'in the direction the index moved' : a.direction;
      return `move the sold legs ${a.steps} strike${a.steps === 1 ? '' : 's'} ${dir}`;
    }
    case 'add_wings':
      return `buy a hedge ${a.steps} strikes beyond every sold leg that has none`;
    case 'scale':
      return `${a.direction === 'up' ? 'add' : 'remove'} ${a.lots} lot${a.lots === 1 ? '' : 's'} on every leg`;
    case 'roll_expiry':
      return `roll ${a.legId ? `leg ${a.legId}` : 'every leg'} to the next expiry`;
  }
}

export function describeRule(rule: AdjustmentRule): string {
  return `When ${describeTrigger(rule.trigger)}, ${describeAction(rule.action)}.`;
}
