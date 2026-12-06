// Expiry settlement: open legs of an expiry that has closed are settled at intrinsic value
// against the last index price, which stands in for the exchange's settlement price (an
// estimate, labelled as one). Ledger keys are per position, so settling twice adds nothing.
// Ported from the web app's shard (settle.ts).
import { instanceMargin, positionPnl, settleExpiry, type LedgerLine } from '@optiq/engine';
import { istDate, istTime, spotKey, withinStandardHours } from '@optiq/shared';
import type { StepContext } from './step';
import { commit, marginInUse, type LoadedRun } from './store';

/** Placeholder (as in the web app): the session close after which today's expiry has closed. */
const SETTLE_AFTER_IST = '15:30';

export async function settleIfExpired(
  ctx: StepContext,
  run: LoadedRun,
  now: number,
): Promise<LoadedRun> {
  const today = istDate(now);
  const closedToday = !withinStandardHours(now) && istTime(now) >= SETTLE_AFTER_IST;
  const due = [
    ...new Set(
      run.state.positions
        .filter((p) => p.open && (p.expiry < today || (p.expiry === today && closedToday)))
        .map((p) => p.expiry),
    ),
  ].sort();
  const spot = ctx.book.quote(spotKey(run.index))?.pricePaise;
  if (due.length === 0 || spot === undefined) return run;

  let state = run.state;
  const ledger: LedgerLine[] = [];
  const settled: Array<{ positionId: string; pricePaise: number }> = [];
  const pendingLegs = (state.inFlight?.legs ?? []).filter((l) => l.status === 'pending');
  for (const expiry of due) {
    const before = state;
    const r = settleExpiry(state, expiry, spot);
    for (const s of r.settled) {
      const p = before.positions.find((x) => x.positionId === s.positionId);
      if (!p) continue;
      ledger.push({
        key: `${run.id}:settle:${s.positionId}`,
        kind: 'settlement',
        amountPaise: positionPnl(p, s.pricePaise),
        note: `Expiry settlement (estimate from closing spot): ${p.instrumentKey}`,
      });
    }
    settled.push(...r.settled);
    state = r.state;
  }
  const held = marginInUse(ctx.fund, run.id);
  const after = instanceMargin(state.positions, spot, run.model.margin);
  if (after !== held) {
    ledger.push({
      key: `${run.id}:settle:${due.join(',')}:margin`,
      kind: after > held ? 'margin_block' : 'margin_release',
      amountPaise: held - after,
      note: 'Margin released at expiry settlement',
    });
  }
  return commit(
    ctx.record,
    ctx.fund,
    run,
    state,
    {
      events: [{ type: 'settlement', payload: { expiries: due, closingSpotPaise: spot, settled } }],
      ledger,
      orderStatus: state.inFlight
        ? []
        : pendingLegs.map((l) => ({ legKey: l.order.legKey, status: 'cancelled' as const })),
    },
    now,
  );
}
