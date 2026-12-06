// The Phase 4 gate on the phone side: strategies run on completed candles and every result
// lands on the server exactly once, whatever goes wrong in between. A reference day runs with
// no trouble; then the same day runs again with the app killed at every kind of step (after a
// change is saved but not sent, between the legs of a batch, after the server stored a change
// but its reply was lost, and offline for a stretch). Each crashed day must end with exactly
// the reference day's fills, ledger and journal: nothing twice, nothing lost.
import { TEST_STRATEGY } from '@optiq/config';
import type { RecordChange, RunState } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { memoryCache } from '../market/cache';
import { createDemoSource } from '../market/demo-source';
import type { Timers } from '../market/feed';
import { createFakeServer } from './fake-server';
import { openOutbox } from './outbox';
import { createRunner } from './runner';

const MINUTE = 60_000;
const OPEN = Date.parse('2026-12-07T09:15:00+05:30'); // a Monday; the weekly expiry is Tuesday
const CLOSES = Array.from({ length: 376 }, (_, i) => OPEN + (i + 1) * MINUTE); // 09:16 .. 15:31

function seedRun(): RunState {
  return {
    id: 'run-1',
    definitionId: 'test-short-straddle@1',
    definition: TEST_STRATEGY.definition,
    index: 'NIFTY',
    mode: 'automatic',
    capitalPaise: 100_000_000,
    maxLossPaise: 5_000_000,
    maxLots: 10,
    lotMultiplier: 1,
    holding: null,
    expiryPick: null,
    status: 'validating',
    rev: 0,
    seq: 0,
    state: null,
    commands: [
      { id: 'c1', request: { command: 'start' }, createdAt: new Date(OPEN).toISOString() },
    ],
    createdAt: new Date(OPEN).toISOString(),
  };
}

class Crash extends Error {}

type Plan = {
  /** Kill the app right after this many changes were saved on the phone (0: never). */
  crashAfterSaves?: number[];
  /** Lose the server's reply to the send at these minutes. */
  loseReplyAt?: number[];
  /** No network for these minutes. */
  offlineAt?: number[];
};

async function runDay(plan: Plan = {}) {
  const server = createFakeServer({ runs: [seedRun()], fundPaise: 100_000_000 });
  const storage = memoryCache();
  const clock = { t: OPEN };
  const timers: Timers = { now: () => clock.t, later: () => () => undefined };
  const source = createDemoSource(() => clock.t);
  let saves = 0;
  let crashes = 0;
  const crashAt = new Set(plan.crashAfterSaves ?? []);

  async function boot() {
    const outbox = await openOutbox(storage);
    const push = outbox.push.bind(outbox);
    outbox.push = async (c: RecordChange) => {
      await push(c);
      saves += 1;
      if (crashAt.has(saves)) {
        crashAt.delete(saves);
        throw new Crash(`killed after save ${saves}`);
      }
    };
    const runner = createRunner({ api: server.api, source, outbox, timers });
    await runner.start();
    runner.stop(); // the test drives the minutes itself
    return runner;
  }

  let runner = await boot();
  for (const [i, close] of CLOSES.entries()) {
    server.faults.offline = plan.offlineAt?.includes(i) ?? false;
    server.faults.loseNextReply = plan.loseReplyAt?.includes(i) ?? false;
    clock.t = close + 5_000;
    for (let attempt = 0; ; attempt += 1) {
      try {
        await runner.candles.roundNow();
        await runner.minute(close);
        break;
      } catch (e) {
        if (!(e instanceof Crash) || attempt > 20) throw e;
        crashes += 1;
        runner = await boot(); // the app restarts and does this minute again
      }
    }
  }
  server.faults.offline = false;
  const last = (CLOSES.at(-1) ?? OPEN) + MINUTE;
  clock.t = last + 5_000;
  await runner.minute(last);
  const stored = server.runs.get('run-1');
  if (!stored) throw new Error('run missing');
  return { server, stored, crashes };
}

function summary(r: Awaited<ReturnType<typeof runDay>>) {
  return {
    fills: [...r.server.fills.entries()].sort(),
    ledger: [...r.server.ledger.entries()].sort(),
    events: r.stored.events.map((e) => `${e.seq}:${e.type}`),
    status: r.stored.run.status,
  };
}

describe('runner: strategies run on candles and land on the server exactly once', () => {
  it('runs a whole day: enters, fills both legs, and exits at the time exit', async () => {
    const day = await runDay();
    const s = summary(day);
    expect(s.events.slice(0, 3)).toEqual(['1:command', '2:validated', '3:enter']);
    expect(s.fills.length).toBeGreaterThanOrEqual(4); // two legs in, two out at least
    expect(s.events.some((e) => e.endsWith(':exit'))).toBe(true);
    expect(s.status).toBe('completed');
    // the journal has no gaps
    expect(day.stored.events.map((e) => e.seq)).toEqual(day.stored.events.map((_, i) => i + 1));
    // the ledger holds charges and releases all margin by the end
    const margin = s.ledger
      .filter(([, l]) => l.kind === 'margin_block' || l.kind === 'margin_release')
      .reduce((sum, [, l]) => sum + l.amountPaise, 0);
    expect(margin).toBe(0);
  }, 30_000); // a whole simulated session: about 8s on CI

  it('gives the same records when the app is killed at every kind of step', async () => {
    const reference = summary(await runDay());
    const saves = reference.events.length; // at least one save per event batch
    const plans: Plan[] = [
      { crashAfterSaves: [1, 2, 3] }, // around the start command and validation
      { crashAfterSaves: [4, 5, 6, 7] }, // between the entry's legs
      { crashAfterSaves: Array.from({ length: Math.min(saves, 40) }, (_, i) => i * 3 + 1) },
      { loseReplyAt: [14, 15, 16, 200, 359, 360] },
      { offlineAt: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] },
      { crashAfterSaves: [5, 9], loseReplyAt: [15, 16], offlineAt: [17, 18, 359] },
    ];
    for (const plan of plans) {
      const day = await runDay(plan);
      expect(summary(day)).toEqual(reference);
      if (plan.crashAfterSaves?.length) expect(day.crashes).toBeGreaterThan(0);
    }
  }, 60_000);
});
