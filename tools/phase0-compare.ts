// Pure helpers for the Phase 0 report: compare 1-minute bars built from the live feed with
// the provider's official 1-minute candles for the same minutes.

/** [minuteStart, open, high, low, close, ticks] as saved by the app. */
export type LiveBar = number[];
/** [minuteStart, open, high, low, close, volume, oi] as saved by the completeness probe. */
export type CandleRow = (number | null)[];

export type Comparison = {
  liveMinutes: number;
  candleMinutes: number;
  both: number;
  closeMatches: number;
  /** Largest close difference seen, in paise. */
  maxCloseDiffPaise: number;
  onlyLive: number;
  onlyCandle: number;
};

export function compareBars(live: readonly LiveBar[], candles: readonly CandleRow[]): Comparison {
  const liveBy = new Map(live.map((b) => [b[0], b[4]]));
  const candleBy = new Map(candles.map((c) => [c[0], c[4]]));
  let both = 0;
  let closeMatches = 0;
  let maxCloseDiffPaise = 0;
  for (const [minute, close] of liveBy) {
    const official = candleBy.get(minute);
    if (official === undefined || official === null || close === undefined) continue;
    both += 1;
    const diff = Math.abs(close - official);
    if (diff === 0) closeMatches += 1;
    maxCloseDiffPaise = Math.max(maxCloseDiffPaise, diff);
  }
  return {
    liveMinutes: liveBy.size,
    candleMinutes: candleBy.size,
    both,
    closeMatches,
    maxCloseDiffPaise,
    onlyLive: liveBy.size - both,
    onlyCandle: candleBy.size - both,
  };
}

type Snapshot = {
  at: number;
  rxBytes: number;
  txBytes: number;
  batteryPct: number;
  charging: boolean;
  powerSave: boolean;
};

/** Data used and battery drop over a session, from the first and last snapshots. */
export function usage(snapshots: readonly Snapshot[]): {
  hours: number;
  dataMb: number;
  batteryDropPct: number | null;
  charged: boolean;
} | null {
  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  if (!first || !last || last.at <= first.at) return null;
  const charged = snapshots.some((s) => s.charging);
  return {
    hours: Math.round(((last.at - first.at) / 3_600_000) * 100) / 100,
    dataMb:
      Math.round(
        ((last.rxBytes - first.rxBytes + last.txBytes - first.txBytes) / 1_048_576) * 100,
      ) / 100,
    batteryDropPct: charged ? null : Math.round((first.batteryPct - last.batteryPct) * 10) / 10,
    charged,
  };
}

/** Gaps between background runs, in minutes. */
export function runGaps(runs: readonly { at: number }[]): {
  count: number;
  medianMin: number | null;
  maxMin: number | null;
} {
  const at = runs.map((r) => r.at).sort((a, b) => a - b);
  const gaps = at
    .slice(1)
    .map((t, i) => (t - (at[i] ?? t)) / 60_000)
    .sort((a, b) => a - b);
  const median = gaps.length ? (gaps[Math.floor(gaps.length / 2)] ?? null) : null;
  const max = gaps.length ? (gaps[gaps.length - 1] ?? null) : null;
  return {
    count: at.length,
    medianMin: median === null ? null : Math.round(median),
    maxMin: max === null ? null : Math.round(max),
  };
}
