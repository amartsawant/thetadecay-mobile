// The paper fill model (placeholder, decision register row 6): fill at the latest traded price
// (live) or the candle close (backtest), moved a fixed number of ticks against the user.
// No fill ever uses a stale price; the caller checks freshness first.
import type { Side } from '@optiq/shared';

export type FillModel = { slippageTicks: number };

export function fillPrice(
  side: Side,
  referencePaise: number,
  tickSizePaise: number,
  model: FillModel,
): { pricePaise: number; slippagePaise: number } {
  const slip = model.slippageTicks * tickSizePaise;
  if (side === 'buy') return { pricePaise: referencePaise + slip, slippagePaise: slip };
  // A sell never fills below one tick, the lowest price an option can trade at.
  const pricePaise = Math.max(tickSizePaise, referencePaise - slip);
  return { pricePaise, slippagePaise: referencePaise - pricePaise };
}
