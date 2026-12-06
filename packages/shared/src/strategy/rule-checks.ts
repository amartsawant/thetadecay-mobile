// Checks across rules and exits that the schema cannot see: lots an action could add, rules the
// stop loss or target always beats, two rules on the same condition that work against each
// other, and per-leg exit lines. All blocking, with a plain message and the path to fix.
import type { AdjustmentRule, AmountSpec, LegSpec, StrategyDefinition } from './definition';
import type { ValidationIssue } from './validate';

/** Most lots one run of an action can add. */
export function addedLots(a: AdjustmentRule['action'], def: StrategyDefinition): number {
  if (a.kind === 'add_hedge') return a.lots;
  if (a.kind === 'add_wings') {
    return def.legs.filter((l) => l.side === 'sell').reduce((s, l) => s + l.lots, 0);
  }
  if (a.kind === 'scale' && a.direction === 'up') return a.lots * def.legs.length;
  return 0;
}

const amountPaise = (a: AmountSpec): number | undefined =>
  a.kind === 'paise' ? a.paise : undefined;

/** A combined-P&L rule the stop loss or profit target always beats can never fire. */
export function shadowedBy(
  rule: AdjustmentRule,
  def: StrategyDefinition,
): { code: string; message: string } | undefined {
  const t = rule.trigger;
  if (t.kind !== 'combined_pnl') return undefined;
  const stop = amountPaise(def.exits.stopLoss);
  const target = def.exits.profitTarget ? amountPaise(def.exits.profitTarget) : undefined;
  if (t.when === 'loss_at_least' && stop !== undefined && t.paise >= stop) {
    return {
      code: 'never_fires',
      message: `Rule ${rule.id} waits for a loss the stop loss closes everything at first.`,
    };
  }
  if (t.when === 'profit_at_least' && target !== undefined && t.paise >= target) {
    return {
      code: 'never_fires',
      message: `Rule ${rule.id} waits for a profit the profit target closes everything at first.`,
    };
  }
  return undefined;
}

/** Which legs an action closes outright: every leg, or one. */
function closes(a: AdjustmentRule['action']): 'all' | string | undefined {
  if (a.kind === 'exit_all') return 'all';
  if (a.kind === 'close_leg') return a.legId;
  return undefined;
}

/** Which legs an action works on: every leg, the sold legs, or one. */
function touches(a: AdjustmentRule['action']): 'all' | 'sold' | string {
  switch (a.kind) {
    case 'close_leg':
    case 'roll_leg':
    case 'add_hedge':
      return a.legId;
    case 'roll_expiry':
      return a.legId ?? 'all';
    case 'shift_sold':
    case 'add_wings':
      return 'sold';
    default:
      return 'all';
  }
}

/**
 * Two rules on the same condition that work against each other: the higher priority closes a
 * leg the other acts on (so the other can never act), the same action twice, or one adds lots
 * while the other removes them.
 */
export function ruleConflicts(def: StrategyDefinition): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const rules = def.adjustments
    .map((rule, i) => ({ rule, i }))
    .filter((r) => r.rule.enabled)
    .sort((a, b) => a.rule.priority - b.rule.priority);
  const sold = new Set(def.legs.filter((l) => l.side === 'sell').map((l) => l.id));
  rules.forEach(({ rule: hi }, n) => {
    for (const { rule: lo, i } of rules.slice(n + 1)) {
      if (JSON.stringify(hi.trigger) !== JSON.stringify(lo.trigger)) continue;
      const at = `adjustments.${i}.action`;
      const closed = closes(hi.action);
      const target = touches(lo.action);
      const hits =
        closed === 'all' ||
        (closed !== undefined &&
          (target === 'all' || target === closed || (target === 'sold' && sold.has(closed))));
      if (hits) {
        out.push({
          path: at,
          code: 'rule_conflict',
          message: `Rule ${hi.id} runs first on the same condition and closes what rule ${lo.id} acts on, so ${lo.id} can never act.`,
        });
      } else if (JSON.stringify(hi.action) === JSON.stringify(lo.action)) {
        out.push({
          path: at,
          code: 'rule_conflict',
          message: `Rules ${hi.id} and ${lo.id} do the same thing on the same condition; keep one.`,
        });
      } else if (
        hi.action.kind === 'scale' &&
        lo.action.kind === 'scale' &&
        hi.action.direction !== lo.action.direction
      ) {
        out.push({
          path: at,
          code: 'rule_conflict',
          message: `Rules ${hi.id} and ${lo.id} add and remove lots on the same condition.`,
        });
      }
    }
  });
  return out;
}

export function exitIssues(def: StrategyDefinition, legs: Map<string, LegSpec>): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const x = def.exits;
  const seen = new Set<string>();
  (x.legExits ?? []).forEach((l, i) => {
    const at = `exits.legExits.${i}`;
    if (!legs.has(l.legId)) {
      out.push({ path: at, code: 'unknown_leg', message: `Leg ${l.legId} does not exist.` });
    }
    if (seen.has(l.legId)) {
      out.push({ path: at, code: 'duplicate_leg', message: `Leg ${l.legId} has two exit lines.` });
    }
    seen.add(l.legId);
    if (!l.stopLossBps && !l.targetBps) {
      out.push({
        path: at,
        code: 'empty',
        message: `Set a stop loss or a target for leg ${l.legId}.`,
      });
    }
    if (l.targetBps && l.targetBps > 10_000 && legs.get(l.legId)?.side === 'sell') {
      out.push({
        path: at,
        code: 'never_fires',
        message: `A sold leg can gain at most 100% of its premium, so leg ${l.legId}'s target can never be reached.`,
      });
    }
  });
  const t = x.trailingStop;
  const target = x.profitTarget ? amountPaise(x.profitTarget) : undefined;
  const from = t ? amountPaise(t.activateAt) : undefined;
  if (t && from !== undefined && target !== undefined && from >= target) {
    out.push({
      path: 'exits.trailingStop',
      code: 'never_fires',
      message: 'The trailing stop starts at or above the profit target, so it can never act.',
    });
  }
  return out;
}
