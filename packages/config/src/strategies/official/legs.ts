// Small builders for the official strategies and their legs, so each strategy reads as its structure.
// Plain data in, plain data out; nothing here sets a strategy value on its own.
import type { ExpirySelector, LegSpec, StrategyDefinition, StrikeMethod } from '@optiq/shared';
import type { ConfigStrategy } from '../test-strategy';

/** Version 1 of a new official strategy: placeholder values, offered to everyone. */
export function official(
  code: string,
  definition: Omit<StrategyDefinition, 'schemaVersion'>,
): ConfigStrategy {
  return {
    code,
    version: 1,
    status: 'unapproved',
    availability: 'everyone',
    definition: { schemaVersion: 1, ...definition },
  };
}

export function leg(
  id: string,
  side: LegSpec['side'],
  optionType: LegSpec['optionType'],
  expiry: ExpirySelector,
  strike: StrikeMethod,
): LegSpec {
  return { id, side, optionType, lots: 1, expiry, strike };
}

export const ATM: StrikeMethod = { method: 'atm', otmSteps: 0 };

export function delta(deltaBps: number): StrikeMethod {
  return { method: 'target_delta', deltaBps };
}

export function otmPct(bps: number): StrikeMethod {
  return { method: 'otm_pct', bps };
}

/** A protective leg N listed strikes beyond an earlier leg of the same option type. */
export function beyond(legId: string, steps: number): StrikeMethod {
  return { method: 'beyond_leg', legId, steps };
}
