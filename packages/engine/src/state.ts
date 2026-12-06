// A fresh instance state, and the small helpers that change it without mutating the input.
import type { StrategyDefinition } from '@optiq/shared';
import type { AlertCode, InstanceConfig, InstanceState, Intent, MarketView } from './types';
import { decisionInputs } from './market';

export function newInstanceState(config: InstanceConfig, def: StrategyDefinition): InstanceState {
  const rules: InstanceState['rules'] = {};
  for (const r of def.adjustments)
    rules[r.id] = { runs: 0, lastFiredAt: null, armed: true, firedAtRefPaise: null };
  return {
    config,
    status: 'draft',
    seq: 0,
    entered: false,
    referenceSpotPaise: null,
    positions: [],
    realisedPnlPaise: 0,
    rules,
    inFlight: null,
    generations: {},
    stopReason: null,
    activeAlerts: [],
  };
}

/** Deep copy, so a caller's state is never changed in place. States are plain JSON. */
export function cloneState(state: InstanceState): InstanceState {
  return structuredClone(state);
}

/**
 * Raise an alert once while its condition lasts. Returns the intent, or nothing when the same
 * alert is already active.
 */
export function raiseAlert(
  state: InstanceState,
  market: MarketView,
  code: AlertCode,
  message: string,
): Intent[] {
  if (state.activeAlerts.includes(code)) return [];
  state.activeAlerts.push(code);
  return [
    {
      kind: 'alert',
      key: `${state.config.instanceId}:${state.seq}:alert:${code}`,
      code,
      message,
      inputs: decisionInputs(state, market),
    },
  ];
}

export function clearAlert(state: InstanceState, code: AlertCode): void {
  state.activeAlerts = state.activeAlerts.filter((c) => c !== code);
}
