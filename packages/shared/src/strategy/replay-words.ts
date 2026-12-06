// The rule replay's explanation in three parts: what the rule does, what it does to profit and
// loss, and the trade-off. Written in trading terms (tested and untested side, roll up or down,
// net credit, breakeven, net delta), with the strikes and rupees from the replay. Describes what
// the trades do to the position at expiry; never what they will achieve.
import type { PayoffLeg } from '../pricing/payoff';
import type { AdjustmentRule } from './definition';
import { describeTrigger } from './describe';
import type { DrawnWhatIf, ReplayFigures, SideFigures } from './replay';

export type ReplayWords = { what: string; pnl: string; tradeoff: string };

/** A starting leg with its id, so a trigger or action can name it by strike. */
export type NamedLeg = PayoffLeg & { legId: string };

const level = (paise: number): string =>
  (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const rupees = (paise: number): string => {
  const r = Math.round(paise / 100);
  return `${r < 0 ? '−' : ''}₹${Math.abs(r).toLocaleString('en-IN')}`;
};
const signed = (paise: number): string =>
  Math.round(paise / 100) > 0 ? `+${rupees(paise)}` : rupees(paise);
const perPoint = (r: number): string => {
  const v = Math.round(r);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN')}`;
};
const name = (l: { strikePaise: number; optionType: 'CE' | 'PE' }): string =>
  `${level(l.strikePaise)} ${l.optionType}`;
const list = (parts: string[]): string =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

function trigger(rule: AdjustmentRule, legs: readonly NamedLeg[], w: DrawnWhatIf): string {
  const t = rule.trigger;
  if (t.kind === 'premium_multiple' && w.watched) {
    const leg = legs.find((l) => l.legId === t.legId);
    const x = Number((t.multiplePct / 100).toFixed(2));
    return `the ${leg?.side === 'buy' ? 'bought' : 'sold'} ${name(w.watched)} trades at ${x}× its entry price`;
  }
  return describeTrigger(t);
}

function orders(w: DrawnWhatIf, legs: readonly NamedLeg[]): string {
  return list(
    w.changes.map((c) => {
      if (c.effect === 'open') return `${c.side === 'sell' ? 'sells' : 'buys'} the ${name(c)}`;
      const held = legs.find((l) => l.legId === c.legId);
      return held?.side === 'buy' ? `sells the bought ${name(c)}` : `buys back the sold ${name(c)}`;
    }),
  );
}

/** The trading term for what the action does, with the direction of the move where it matters. */
function term(rule: AdjustmentRule, w: DrawnWhatIf, f: ReplayFigures, index: string): string {
  const a = rule.action;
  const up = w.direction === 'up';
  const moved = w.direction !== 'now';
  switch (a.kind) {
    case 'roll_leg': {
      const closed = w.changes.find((c) => c.effect === 'close');
      if (!closed || !moved)
        return 'This moves the leg to the same distance from the new at-the-money strike.';
      if (closed.side === 'buy') {
        // Buying to close: it was a sold leg.
        const tested = (up && closed.optionType === 'CE') || (!up && closed.optionType === 'PE');
        return tested
          ? `This rolls the tested side ${up ? 'up' : 'down'}, away from ${index}.`
          : `This rolls the untested side ${up ? 'up' : 'down'}, closer to ${index}${
              f.netCashPaise > 0 ? ', so it collects more premium' : ''
            }.`;
      }
      return `This moves the bought ${closed.optionType} ${up ? 'up' : 'down'} with ${index}.`;
    }
    case 'close_leg':
      return 'This takes that leg off; the other legs stay as they are.';
    case 'add_hedge':
    case 'add_wings':
      return 'This buys protection beyond the sold strikes, so the loss past the new strikes is capped.';
    case 'exit_all':
      return 'This closes the whole position.';
    case 'recenter':
      return 'This re-centres every leg on the new at-the-money strike.';
    case 'shift_sold':
      return `This moves the sold strikes ${a.steps} strike${a.steps === 1 ? '' : 's'} ${
        a.direction === 'with_move' ? (up ? 'up' : 'down') : a.direction
      }.`;
    case 'scale':
      return `This ${a.direction === 'up' ? 'adds' : 'removes'} ${a.lots} lot${a.lots === 1 ? '' : 's'} at the same strikes, so P&L per index point ${a.direction === 'up' ? 'grows' : 'shrinks'}.`;
    case 'roll_expiry':
      return 'This moves the position to the next expiry.';
  }
}

function capText(s: SideFigures): string {
  if (s.uncapped.above && s.uncapped.below) return 'uncapped on both sides';
  if (s.uncapped.above) return 'uncapped on the upside';
  if (s.uncapped.below) return 'uncapped on the downside';
  return s.maxLossPaise === null ? 'uncapped' : rupees(s.maxLossPaise);
}

export function replayWords(
  rule: AdjustmentRule,
  w: DrawnWhatIf,
  f: ReplayFigures,
  legs: readonly NamedLeg[],
  index: string,
): ReplayWords {
  const up = w.direction === 'up';
  const moveWord = up ? 'rise' : 'fall';
  const when =
    w.direction === 'now'
      ? `This rule would fire at today's level, ${level(w.triggerSpotPaise)}.`
      : `When ${trigger(rule, legs, w)}, ${index} is ${w.estimatedLevel ? 'about ' : ''}${level(
          w.triggerSpotPaise,
        )}.`;
  const what = `${when} Optiq ${orders(w, legs)}. ${term(rule, w, f, index)}`;

  const pnl: string[] = [];
  const closes = w.changes.filter((c) => c.effect === 'close');
  if (closes.length === 1 && closes[0]) {
    pnl.push(`Closing the ${name(closes[0])} books ${signed(f.bookedPaise)} on it.`);
  } else if (closes.length > 1) {
    pnl.push(`The legs it closes book ${signed(f.bookedPaise)}.`);
  }
  if (w.changes.some((c) => c.effect === 'open') && Math.round(f.netCashPaise / 100) !== 0) {
    pnl.push(
      `The orders are a net ${f.netCashPaise > 0 ? 'credit' : 'debit'} of ${rupees(Math.abs(f.netCashPaise))}.`,
    );
  }
  const b = f.before;
  const a = f.after;
  if (
    b.maxProfitPaise !== null &&
    a.maxProfitPaise !== null &&
    b.maxProfitPaise !== a.maxProfitPaise
  ) {
    pnl.push(
      `Max profit at expiry goes from ${rupees(b.maxProfitPaise)} to ${rupees(a.maxProfitPaise)}.`,
    );
  }
  if (capText(b) !== capText(a)) {
    pnl.push(`Max loss at expiry goes from ${capText(b)} to ${capText(a)}.`);
  }
  const be = (s: SideFigures): string => s.breakEvensPaise.map(level).join(' and ') || 'none';
  if (be(b) !== be(a) && a.breakEvensPaise.length > 0) {
    pnl.push(`Breakevens move from ${be(b)} to ${be(a)}.`);
  }
  if (w.direction !== 'now' && Math.round(w.netDeltaBefore) !== Math.round(w.netDeltaAfter)) {
    // Gain per point if the move carries on: delta times the direction.
    const dir = up ? 1 : -1;
    const was = w.netDeltaBefore * dir;
    const now = w.netDeltaAfter * dir;
    const effect =
      was < 0 && now > was
        ? `, so a further ${moveWord} costs less per point`
        : now < was && now < 0
          ? `, so a further ${moveWord} costs more per point`
          : '';
    pnl.push(
      `Net delta goes from ${perPoint(w.netDeltaBefore)} to ${perPoint(w.netDeltaAfter)} per index point${effect}.`,
    );
  }

  const trade: string[] = [];
  const r = f.reverse;
  if (r && r.afterPaise < r.beforePaise - 10_000) {
    trade.push(
      `If ${index} turns back to ${level(r.levelPaise)}, the old ${up ? 'lower' : 'upper'} breakeven, P&L at expiry is ${rupees(r.afterPaise)} instead of about ₹0.`,
    );
  }
  if (f.netCashPaise < 0 && w.changes.some((c) => c.effect === 'open')) {
    trade.push(`It pays ${rupees(-f.netCashPaise)} more premium than it takes in.`);
  }
  if (a.uncapped.above || a.uncapped.below) {
    trade.push(`The loss is still ${capText(a)}.`);
  }
  if (rule.action.kind === 'exit_all') {
    trade.push('Nothing stays open, so a move back in your favour no longer helps.');
  }
  trade.push("The strategy's stop loss and your maximum loss still apply.");
  return { what, pnl: pnl.join(' '), tradeoff: trade.join(' ') };
}
