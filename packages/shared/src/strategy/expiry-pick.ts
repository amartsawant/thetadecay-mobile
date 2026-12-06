// Which expiry a run trades (amar, 1 Dec 2026): the user may pick the nearest, the next or the
// monthly expiry when starting a strategy whose legs all share one plain expiry choice. It changes
// only that run; the strategy's approved settings stay as written. Strategies that pick their
// expiry by days to expiry (weekly 3 to 6 days, monthly 40 to 50) keep their own rule, since
// another expiry would break that rule; the start screen shows the date it resolves to instead.
import { z } from 'zod';
import type { ExpirySelector, StrategyDefinition } from './definition';
import { withHolding, type Holding } from './holding';

export const expiryPickSchema = z.enum(['nearest', 'next', 'monthly']);
export type ExpiryPick = z.infer<typeof expiryPickSchema>;

const SELECTOR: Record<ExpiryPick, ExpirySelector> = {
  nearest: { kind: 'nth', n: 1 },
  next: { kind: 'nth', n: 2 },
  monthly: { kind: 'monthly' },
};

const PLAIN = new Set(['nth', 'nearest_weekly', 'next_weekly', 'monthly']);

/** Can a run of this strategy pick its expiry? One plain expiry choice and no days-to-expiry rule. */
export function canPickExpiry(def: StrategyDefinition): boolean {
  if (def.entry.days?.kind === 'days_to_expiry') return false;
  const first = def.legs[0]?.expiry;
  if (!first || !PLAIN.has(first.kind)) return false;
  const same = JSON.stringify(first);
  return def.legs.every((l) => JSON.stringify(l.expiry) === same);
}

/** The definition with every leg on the picked expiry; undefined keeps the strategy as written. */
export function withExpiryPick(
  def: StrategyDefinition,
  pick: ExpiryPick | undefined | null,
): StrategyDefinition {
  if (!pick || !canPickExpiry(def)) return def;
  return { ...def, legs: def.legs.map((l) => ({ ...l, expiry: SELECTOR[pick] })) };
}

/** The definition a run trades: its expiry pick, then its intraday or carry choice. */
export function runDefinition(
  def: StrategyDefinition,
  run: { holding?: Holding | null; expiryPick?: ExpiryPick | null },
): StrategyDefinition {
  return withHolding(withExpiryPick(def, run.expiryPick), run.holding);
}
