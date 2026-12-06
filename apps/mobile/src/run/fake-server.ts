// An in-memory stand-in for the server's run routes, with the same rules as apps/api/src/runs:
// a change must be the next revision, one already stored is skipped, and a fill or ledger key
// can be written once only (a second write throws, which is what the tests look for). Tests only.
import type { ApiResult } from '../api/client';
import type { RecordChange, RunState, RunStatesResponse } from '@optiq/shared';

type Stored = { run: RunState; events: Array<{ seq: number; type: string }> };

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createFakeServer(seed: { runs: RunState[]; fundPaise: number }) {
  const runs = new Map<string, Stored>(seed.runs.map((r) => [r.id, { run: { ...r }, events: [] }]));
  const fills = new Map<string, number>();
  const ledger = new Map<string, { runId: string; kind: string; amountPaise: number }>();
  const done = new Set<string>();
  let lease: { id: string; device: string } | null = null;
  let n = 0;
  /** Set to make the next send apply its changes but lose the reply. */
  const faults = { loseNextReply: false, offline: false };

  function apply(c: RecordChange): 'applied' | 'duplicate' {
    const s = runs.get(c.instanceId);
    if (!s) throw new Error('not_found');
    if (c.rev <= s.run.rev) return 'duplicate';
    if (c.rev !== s.run.rev + 1 || c.baseSeq !== s.run.seq) throw new Error('revision_gap');
    c.events.forEach((e, i) => s.events.push({ seq: c.baseSeq + 1 + i, type: e.type }));
    if (c.fill) {
      if (fills.has(c.fill.legKey)) throw new Error(`duplicate fill ${c.fill.legKey}`);
      fills.set(c.fill.legKey, c.fill.pricePaise);
    }
    for (const l of c.ledger ?? []) {
      if (!ledger.has(l.key))
        ledger.set(l.key, { runId: c.instanceId, kind: l.kind, amountPaise: l.amountPaise });
    }
    if (c.command) done.add(c.command.id);
    s.run = {
      ...s.run,
      rev: c.rev,
      seq: c.baseSeq + c.events.length,
      status: c.status,
      state: c.state,
      holding: c.holding ?? s.run.holding,
    };
    return 'applied';
  }

  const api = {
    runLease: async (takeOver = false) => {
      void takeOver;
      if (faults.offline) return { ok: false as const, status: 0, error: 'offline' };
      lease ??= { id: `lease-${(n += 1)}`, device: 'phone' };
      return {
        ok: true as const,
        data: {
          held: true as const,
          leaseId: lease.id,
          expiresAt: new Date(Date.UTC(2100, 0)).toISOString(),
        },
      };
    },
    runStates: async (): Promise<ApiResult<RunStatesResponse>> => {
      if (faults.offline) return { ok: false, status: 0, error: 'offline' };
      const marginByRun: Record<string, number> = {};
      let total = seed.fundPaise;
      for (const l of ledger.values()) {
        total += l.amountPaise;
        if (l.kind === 'margin_block' || l.kind === 'margin_release') {
          marginByRun[l.runId] = (marginByRun[l.runId] ?? 0) - l.amountPaise;
        }
      }
      return {
        ok: true,
        data: {
          runs: [...runs.values()].map((s) => ({
            ...s.run,
            commands: s.run.commands.filter((c) => !done.has(c.id)),
          })),
          paperOverrides: {},
          ledger: {
            totalPaise: total,
            marginInUsePaise: Object.values(marginByRun).reduce((a, b) => a + b, 0),
            marginByRun,
          },
        },
      };
    },
    sendRecords: async (body: {
      leaseId: string;
      changes: RecordChange[];
    }): Promise<ApiResult<unknown>> => {
      if (faults.offline) return { ok: false, status: 0, error: 'offline' };
      if (!lease || body.leaseId !== lease.id)
        return { ok: false, status: 409, error: 'lease_lost' };
      // all or nothing, like the server's transaction
      const backup = new Map(
        [...runs].map(([k, v]) => [k, { run: { ...v.run }, events: [...v.events] }]),
      );
      const fillBackup = new Map(fills);
      const ledgerBackup = new Map(ledger);
      try {
        const results = body.changes.map((c) => ({
          instanceId: c.instanceId,
          rev: c.rev,
          outcome: apply(c),
        }));
        if (faults.loseNextReply) {
          faults.loseNextReply = false;
          return { ok: false, status: 0, error: 'offline' };
        }
        return { ok: true, data: { results } };
      } catch (e) {
        runs.clear();
        for (const [k, v] of backup) runs.set(k, v);
        fills.clear();
        for (const [k, v] of fillBackup) fills.set(k, v);
        ledger.clear();
        for (const [k, v] of ledgerBackup) ledger.set(k, v);
        const msg = e instanceof Error ? e.message : 'error';
        if (msg.startsWith('duplicate fill')) throw e;
        return { ok: false, status: 409, error: msg };
      }
    },
  };
  return { api, runs, fills, ledger, faults };
}
