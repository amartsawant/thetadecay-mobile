// Which list a strategy belongs in on the Ready-made tab: Monthly, Weekly or Daily. Worked out
// from the definition itself, so an admin edit can never leave a strategy in the wrong list.
// Daily: it closes everything at a time of day (an intraday strategy). Weekly: a leg uses a
// weekly expiry. Monthly: everything else (monthly or later expiries).
import { z } from 'zod';
import type { StrategyDefinition } from './definition';

export const strategyHorizonSchema = z.enum(['monthly', 'weekly', 'daily']);
export type StrategyHorizon = z.infer<typeof strategyHorizonSchema>;

export function strategyHorizon(def: StrategyDefinition): StrategyHorizon {
  if (def.exits.timeExit) return 'daily';
  const weekly = def.legs.some(
    (l) => l.expiry.kind === 'nearest_weekly' || l.expiry.kind === 'next_weekly',
  );
  return weekly ? 'weekly' : 'monthly';
}
