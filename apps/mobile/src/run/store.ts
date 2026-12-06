// The runner's working copy of the user's runs and paper fund, and how each change is recorded.
// The phone is the only writer while it holds the run lease, so this copy stays exact: it
// starts from the server's state and adds each change the phone makes. Every change becomes
// one record (the run's next revision) in the outbox, which sends them to the server in order.
// The server is the source of truth: on any disagreement the runner reloads from it.
import { paperModel, STRATEGY_LIMITS, type PaperModel } from '@optiq/config';
import {
  newInstanceState,
  type InstanceState,
  type LedgerLine,
  type OrderRequest,
} from '@optiq/engine';
import {
  expiryPickSchema,
  holdingSchema,
  runDefinition,
  strategyDefinitionSchema,
  type RecordChange,
  type RunState,
  type RunStatesResponse,
  type StrategyDefinition,
} from '@optiq/shared';

export type LoadedRun = {
  id: string;
  index: string;
  /** The strategy as started; `def` is it with the run's holding and expiry choices. */
  base: StrategyDefinition;
  def: StrategyDefinition;
  state: InstanceState;
  /** Revision of the last change recorded (sent or waiting in the outbox). */
  rev: number;
  holding: string | null;
  expiryPick: string | null;
  model: PaperModel;
};

export type Change = Omit<
  RecordChange,
  'instanceId' | 'rev' | 'baseSeq' | 'at' | 'status' | 'state' | 'ledger' | 'newOrders' | 'holding'
> & {
  newOrders?: { intentKey: string; orders: OrderRequest[] };
  ledger?: LedgerLine[];
  /** The run's new intraday or carry choice (set_holding). */
  holding?: 'intraday' | 'carry';
};

export function toLoaded(r: RunState, overrides: unknown): LoadedRun {
  const holding = holdingSchema.safeParse(r.holding);
  const pick = expiryPickSchema.safeParse(r.expiryPick);
  const base = strategyDefinitionSchema.parse(r.definition);
  const def = runDefinition(base, {
    holding: holding.success ? holding.data : null,
    expiryPick: pick.success ? pick.data : null,
  });
  const state =
    (r.state as InstanceState | null) ??
    newInstanceState(
      {
        instanceId: r.id,
        index: r.index,
        mode: r.mode as InstanceState['config']['mode'],
        capitalPaise: r.capitalPaise,
        maxLossPaise: r.maxLossPaise,
        maxLots: Math.min(r.maxLots, STRATEGY_LIMITS.maxLots),
        lotMultiplier: r.lotMultiplier,
      },
      def,
    );
  return {
    id: r.id,
    index: r.index,
    base,
    def,
    state,
    rev: r.rev,
    holding: r.holding,
    expiryPick: r.expiryPick,
    model: paperModel(overrides),
  };
}

/** The paper fund as the ledger has it, kept up to date with each change the phone records. */
export type Fund = {
  totalPaise: number;
  marginByRun: Map<string, number>;
  /** Fills known by leg key, so a leg is never filled twice. */
  fills: Map<string, number>;
};

export function fundFrom(s: RunStatesResponse['ledger']): Fund {
  return {
    totalPaise: s.totalPaise,
    marginByRun: new Map(Object.entries(s.marginByRun)),
    fills: new Map(),
  };
}

export const marginInUse = (fund: Fund, runId: string): number => fund.marginByRun.get(runId) ?? 0;

export const accountMarginInUse = (fund: Fund): number =>
  [...fund.marginByRun.values()].reduce((a, b) => a + b, 0);

export type Recorder = (change: RecordChange) => Promise<void>;

/** Adds one recorded change's ledger lines and fill to the fund. */
export function addToFund(fund: Fund, rec: RecordChange): void {
  for (const l of rec.ledger ?? []) {
    fund.totalPaise += l.amountPaise;
    if (l.kind === 'margin_block' || l.kind === 'margin_release') {
      fund.marginByRun.set(rec.instanceId, marginInUse(fund, rec.instanceId) - l.amountPaise);
    }
  }
  if (rec.fill) fund.fills.set(rec.fill.legKey, rec.fill.pricePaise);
}

/**
 * Records one change: the run's next revision, its journal events numbered after the state's
 * sequence, and the new state. Updates the fund with its ledger lines and fill.
 */
export async function commit(
  record: Recorder,
  fund: Fund,
  run: LoadedRun,
  next: InstanceState,
  change: Change,
  at: number,
): Promise<LoadedRun> {
  const state: InstanceState = { ...next, seq: run.state.seq + change.events.length };
  const { holding, ledger, ...rest } = change;
  const rec: RecordChange = {
    ...rest,
    ...(ledger?.length ? { ledger: ledger.map((l) => ({ ...l, kind: l.kind as never })) } : {}),
    instanceId: run.id,
    rev: run.rev + 1,
    baseSeq: run.state.seq,
    at,
    status: state.status,
    state: state as unknown as Record<string, unknown>,
  };
  await record(rec);
  addToFund(fund, rec);
  return { ...run, state, rev: run.rev + 1, ...(holding !== undefined ? { holding } : {}) };
}
