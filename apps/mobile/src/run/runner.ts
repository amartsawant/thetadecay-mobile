// The phone's strategy runner: while this phone holds the run lease it runs every live strategy
// of the user, once a minute, on completed 1-minute candles. Each minute: apply queued commands,
// settle expired legs, step each run (decide, then fill), and send the records to the server.
// The server is the source of truth: on start, and whenever it disagrees, the runner reloads
// from it plus whatever is still waiting in the outbox. Another phone may hold the lease; then
// this one runs nothing and says so.
import type { DataSource, IndexCode } from '@optiq/adapters';
import { TERMINAL } from '@optiq/engine';
import type { RecordChange, RunStatesResponse } from '@optiq/shared';
import { istDate, withinStandardHours } from '@optiq/shared';
import type { ApiResult } from '../api/client';
import { browserTimers, type Timers } from '../market/feed';
import { createMinuteCandles, lastClosedMinute } from '../market/minute-candles';
import { createMarketBook } from './book';
import { applyUserCommand } from './commands';
import { neededKeys } from './needed';
import type { Outbox, SendResult } from './outbox';
import { settleIfExpired } from './settle';
import { stepRun, type StepContext } from './step';
import { addToFund, fundFrom, toLoaded, type LoadedRun } from './store';

export type RunnerApi = {
  runLease: (takeOver?: boolean) => Promise<
    ApiResult<
      | { held: true; leaseId: string; expiresAt: string }
      | {
          held: false;
          holder: { platform: string; model: string | null; lastSeenAt: string };
          expiresAt: string;
        }
    >
  >;
  runStates: () => Promise<ApiResult<RunStatesResponse>>;
  sendRecords: (body: { leaseId: string; changes: RecordChange[] }) => Promise<ApiResult<unknown>>;
};

export type RunnerStatus =
  | { kind: 'idle' }
  | { kind: 'running'; runs: number; pending: number; lastMinute: number | null }
  | { kind: 'other_phone'; holder: string }
  | { kind: 'offline'; pending: number };

const MINUTE = 60_000;
/** How long after the close the runner keeps fetching candles (the last minutes, settlement). */
const AFTER_CLOSE_MS = 10 * MINUTE;
/** Renew the lease when less than this is left (it lasts 3 minutes). */
const RENEW_BEFORE_MS = 2 * MINUTE;

export type Runner = ReturnType<typeof createRunner>;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createRunner(deps: {
  api: RunnerApi;
  source: DataSource;
  outbox: Outbox;
  timers?: Timers;
  onStatus?: (s: RunnerStatus) => void;
}) {
  const timers = deps.timers ?? browserTimers;
  const book = createMarketBook();
  const runs = new Map<string, LoadedRun>();
  const applied = new Set<string>();
  let lease: { id: string; expiresAt: number } | null = null;
  let status: RunnerStatus = { kind: 'idle' };
  let lastMinute: number | null = null;
  const ctx: StepContext = {
    book,
    fund: fundFrom({ totalPaise: 0, marginInUsePaise: 0, marginByRun: {} }),
    waitingSince: new Map(),
    record: async (c) => {
      await deps.outbox.push(c);
      if (c.command) applied.add(c.command.id);
    },
  };
  const candles = createMinuteCandles(
    deps.source,
    { onCandle: (key, c) => book.candle(key, c) },
    timers,
  );

  const setStatus = (s: RunnerStatus): void => {
    status = s;
    deps.onStatus?.(s);
  };

  async function takeLease(takeOver = false): Promise<boolean> {
    const r = await deps.api.runLease(takeOver);
    if (!r.ok) {
      setStatus({ kind: 'offline', pending: deps.outbox.pending().length });
      return lease !== null && lease.expiresAt > timers.now();
    }
    if (!r.data.held) {
      lease = null;
      const h = r.data.holder;
      setStatus({ kind: 'other_phone', holder: h.model ?? h.platform });
      return false;
    }
    lease = { id: r.data.leaseId, expiresAt: Date.parse(r.data.expiresAt) };
    return true;
  }

  /** The server's runs plus what is still waiting in the outbox. Returns false when offline. */
  async function load(): Promise<boolean> {
    const r = await deps.api.runStates();
    if (!r.ok) return false;
    ctx.fund = fundFrom(r.data.ledger);
    runs.clear();
    applied.clear();
    const pending = deps.outbox.pending();
    for (const s of r.data.runs) {
      const mine = pending.filter((c) => c.instanceId === s.id && c.rev > s.rev);
      const last = mine.at(-1);
      const base = last
        ? {
            ...s,
            rev: last.rev,
            seq: (last.state as { seq: number }).seq,
            status: last.status,
            state: last.state,
            holding: last.holding ?? s.holding,
          }
        : s;
      for (const c of mine) {
        addToFund(ctx.fund, c);
        if (c.command) applied.add(c.command.id);
      }
      const run = toLoaded(base, r.data.paperOverrides);
      if (!TERMINAL.includes(run.state.status) || s.commands.length) runs.set(run.id, run);
      commandsOf.set(s.id, s.commands);
    }
    return true;
  }
  const commandsOf = new Map<string, RunStatesResponse['runs'][number]['commands']>();

  async function loadContracts(now: number): Promise<void> {
    const indexes = new Set([...runs.values()].map((r) => r.index as IndexCode));
    if (book.listedOn() === istDate(now) || indexes.size === 0) return;
    for (const index of indexes) {
      const { contracts } = await deps.source.optionContracts(index);
      book.setContracts(index, contracts, now);
    }
  }

  function retrack(now: number): void {
    const keys = neededKeys([...runs.values()], (i) => book.view(i, now), book.listed, now);
    const since = lastClosedMinute(now) - MINUTE;
    for (const k of keys) candles.track(k, since);
  }

  async function send(req: { leaseId: string; changes: RecordChange[] }): Promise<SendResult> {
    const r = await deps.api.sendRecords(req);
    return r.ok
      ? { ok: true, data: r.data as never }
      : { ok: false, status: r.status, error: r.error };
  }

  /** One minute's work, decided as of `closeMs` (a minute close). */
  async function minute(closeMs: number): Promise<void> {
    if (!lease || lease.expiresAt - timers.now() < RENEW_BEFORE_MS) {
      if (!(await takeLease())) return;
    }
    const leaseId = lease?.id ?? '';
    // Pick up new runs and queued commands. Offline: carry on with what is here.
    const before = await deps.outbox.flush(send, leaseId);
    if (before.kind === 'lease_lost') {
      lease = null;
      return;
    }
    if (before.kind !== 'offline') await load();
    await loadContracts(closeMs);
    for (const [id, cmds] of commandsOf) {
      for (const cmd of cmds) {
        const run = runs.get(id);
        if (!run || applied.has(cmd.id)) continue;
        runs.set(
          id,
          await applyUserCommand(ctx, run, { id: cmd.id, request: cmd.request }, closeMs),
        );
      }
    }
    for (const [id, run] of runs) {
      let r = await settleIfExpired(ctx, run, closeMs);
      if (!TERMINAL.includes(r.state.status))
        r = await stepRun(ctx, r, book.view(r.index, closeMs));
      runs.set(id, r);
    }
    lastMinute = closeMs;
    retrack(timers.now());
    const after = await deps.outbox.flush(send, leaseId);
    if (after.kind === 'lease_lost') lease = null;
    if (after.kind === 'resync') {
      // The server holds something else: its copy wins. Drop what was waiting and reload.
      for (const id of runs.keys()) await deps.outbox.dropRun(id);
      await load();
    }
    const pending = deps.outbox.pending().length;
    setStatus(
      after.kind === 'offline'
        ? { kind: 'offline', pending }
        : { kind: 'running', runs: runs.size, pending, lastMinute },
    );
  }

  let cancel: (() => void) | null = null;
  let running = false;

  function schedule(): void {
    if (!running) return;
    const now = timers.now();
    const next = Math.floor(now / MINUTE) * MINUTE + MINUTE + 5_000;
    cancel = timers.later(() => void tick().finally(schedule), next - now);
  }

  async function tick(): Promise<void> {
    const now = timers.now();
    const close = lastClosedMinute(now) + MINUTE;
    const session = withinStandardHours(close - 1) || withinStandardHours(close - AFTER_CLOSE_MS);
    if (session && runs.size) await candles.roundNow();
    await minute(close);
  }

  return {
    async start(takeOver = false): Promise<void> {
      if (running) return;
      running = true;
      if (await takeLease(takeOver)) {
        await load();
        await loadContracts(timers.now());
        retrack(timers.now());
      }
      schedule();
    },
    stop(): void {
      running = false;
      cancel?.();
      cancel = null;
    },
    /** Exposed for tests and the catch-up replay (Phase 5). */
    minute,
    load,
    book,
    candles,
    runs: (): ReadonlyMap<string, LoadedRun> => runs,
    fund: () => ctx.fund,
    status: (): RunnerStatus => status,
  };
}
