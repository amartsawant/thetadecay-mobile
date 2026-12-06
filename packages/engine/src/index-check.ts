// The index step of validation: can this definition be placed on this index at all? It needs
// the expiries and strikes the index lists today, so it lives beside strike resolution. Strike
// distances that depend on spot are checked again when the instance actually enters.
// A monthly-DTE leg is checked only for "monthly contracts exist": whether one falls in the
// window depends on the day, and the instance simply waits until it does.
import type { StrategyDefinition, ValidationIssue } from '@optiq/shared';
import { selectExpiry } from './strikes';
import type { ExpiryListing } from './types';

export function checkDefinitionForIndex(
  def: StrategyDefinition,
  expiries: readonly ExpiryListing[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  def.legs.forEach((leg, i) => {
    const expiry = selectExpiry(expiries, leg.expiry);
    if (!expiry) {
      issues.push({
        path: `legs.${i}.expiry`,
        code: 'no_expiry',
        message:
          leg.expiry.kind === 'nearest_weekly' || leg.expiry.kind === 'next_weekly'
            ? `Leg ${leg.id} needs weekly contracts, which this index does not list.`
            : leg.expiry.kind === 'monthly_dte'
              ? `Leg ${leg.id} needs monthly contracts, which this index does not list.`
              : `Leg ${leg.id} needs an expiry this index does not list.`,
      });
      return;
    }
    if (leg.strike.method === 'fixed' && !expiry.strikesPaise.includes(leg.strike.strikePaise)) {
      issues.push({
        path: `legs.${i}.strike`,
        code: 'no_strike',
        message: `Leg ${leg.id} uses a strike this index does not list for ${expiry.date}.`,
      });
    }
  });
  return issues;
}
