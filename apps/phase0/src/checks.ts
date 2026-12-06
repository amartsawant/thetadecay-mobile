// The one-tap checks. Each returns a plain result object that is shown and saved as is.
import { SourceError, spotKey, type DataSource, type OptionContract } from '@optiq/adapters';
import { byDate, candleStats } from './candle-stats';
import { DeviceProbe } from './native';
import { istDate, istMinuteOfDay, weekdaysBefore } from './time';

const errorText = (e: unknown): string =>
  e instanceof SourceError ? e.message : e instanceof Error ? e.name : 'unknown error';

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value?: T; error?: string }> {
  const t0 = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - t0), value };
  } catch (e) {
    return { ms: Math.round(performance.now() - t0), error: errorText(e) };
  }
}

export async function tokenCheck(source: DataSource): Promise<unknown> {
  const r = await timed(() => source.checkToken('NIFTY'));
  return { ms: r.ms, ok: !r.error, error: r.error, spotPaise: r.value?.spotPaise ?? null };
}

/** Option contracts (small endpoint) and the full instrument master (large file). */
export async function contractsCheck(source: DataSource): Promise<{
  result: unknown;
  contracts: OptionContract[];
}> {
  const c = await timed(() => source.optionContracts('NIFTY'));
  const contracts = c.value?.contracts ?? [];
  const expiries = [...new Set(contracts.map((x) => x.expiry))].sort();
  const before = await DeviceProbe.stats().catch(() => null);
  const m = await timed(() => source.masterSummary());
  const after = await DeviceProbe.stats().catch(() => null);
  return {
    contracts,
    result: {
      optionContracts: {
        ms: c.ms,
        error: c.error,
        count: contracts.length,
        skipped: c.value?.skipped ?? null,
        expiries: expiries.slice(0, 8),
        lotSizes: [...new Set(contracts.map((x) => x.lotSize))],
        tickSizesPaise: [...new Set(contracts.map((x) => x.tickSizePaise))],
      },
      instrumentMaster: {
        ms: m.ms,
        error: m.error,
        ...m.value,
        appBytesReceived: before && after ? after.rxBytes - before.rxBytes : null,
      },
    },
  };
}

export type Picked = { keys: string[]; atm: string[] };

/** The index plus the nearest expiry's ATM and two strikes either side, calls and puts. */
export function pickInstruments(
  contracts: readonly OptionContract[],
  spotPaise: number,
  today: string,
): Picked {
  const live = contracts.filter((c) => c.expiry >= today);
  const expiry = [...new Set(live.map((c) => c.expiry))].sort()[0];
  if (!expiry) return { keys: [spotKey('NIFTY')], atm: [] };
  const near = live.filter((c) => c.expiry === expiry);
  const strikes = [...new Set(near.map((c) => c.strikePaise))].sort((a, b) => a - b);
  const distance = strikes.map((k) => Math.abs(k - spotPaise));
  const atm = distance.indexOf(Math.min(...distance));
  const chosen = new Set(strikes.slice(Math.max(0, atm - 2), atm + 3));
  const legs = near.filter((c) => chosen.has(c.strikePaise));
  return {
    keys: [spotKey('NIFTY'), ...legs.map((c) => c.key)],
    atm: legs.filter((c) => c.strikePaise === strikes[atm]).map((c) => c.key),
  };
}

/** Today's candles for each instrument, and the last 5 weekdays for the index and ATM pair. */
export async function candlesCheck(source: DataSource, picked: Picked): Promise<unknown> {
  const now = Date.now();
  const today = istDate(now);
  const upTo = istMinuteOfDay(now) - 1;
  const intraday: Record<string, unknown> = {};
  for (const key of picked.keys) {
    const r = await timed(() => source.intradayCandles(key));
    intraday[key] = {
      ms: r.ms,
      error: r.error,
      ...(r.value && candleStats(r.value.candles, today, upTo)),
    };
  }
  const days = weekdaysBefore(today, 5);
  const [newest = today, oldest = today] = [days[0], days[days.length - 1]];
  const past: Record<string, unknown> = {};
  for (const key of [spotKey('NIFTY'), ...picked.atm]) {
    const r = await timed(() => source.historicalCandles(key, oldest, newest));
    const perDay: Record<string, unknown> = {};
    for (const [d, list] of byDate(r.value?.candles ?? [])) perDay[d] = candleStats(list, d);
    past[key] = { ms: r.ms, error: r.error, days: perDay };
  }
  return { today, intraday, past };
}

/** After the close: are today's candles complete yet? Run at several times each evening. */
export async function completenessProbe(
  source: DataSource,
  keys: readonly string[],
): Promise<unknown> {
  const today = istDate(Date.now());
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const i = await timed(() => source.intradayCandles(key));
    const h = await timed(() => source.historicalCandles(key, today, today));
    out[key] = {
      intraday: {
        ms: i.ms,
        error: i.error,
        ...(i.value && candleStats(i.value.candles, today)),
        // The candles themselves, for the live-versus-candle comparison in the report.
        rows: (i.value?.candles ?? []).map((c) => [
          c.startMs,
          c.openPaise,
          c.highPaise,
          c.lowPaise,
          c.closePaise,
          c.volume,
          c.oi,
        ]),
      },
      historicalToday: {
        ms: h.ms,
        error: h.error,
        ...(h.value && candleStats(h.value.candles, today)),
      },
    };
  }
  return { today, probedAt: Date.now(), instruments: out };
}

/** Expired contracts: the expiry list, one expiry's contracts, and one contract's candles. */
export async function expiredCheck(source: DataSource): Promise<unknown> {
  const e = await timed(() => source.expiredExpiries('NIFTY'));
  const latest = e.value?.[e.value.length - 1];
  if (!latest) return { expiries: { ms: e.ms, error: e.error, count: 0 } };
  const c = await timed(() => source.expiredContracts('NIFTY', latest));
  const calls = (c.value?.contracts ?? []).filter((x) => x.optionType === 'CE');
  const mid = calls.sort((a, b) => a.strikePaise - b.strikePaise)[Math.floor(calls.length / 2)];
  const oldest = weekdaysBefore(latest, 4).pop() ?? latest;
  const k = mid ? await timed(() => source.expiredCandles(mid.key, oldest, latest)) : null;
  const perDay: Record<string, unknown> = {};
  for (const [d, list] of byDate(k?.value?.candles ?? [])) perDay[d] = candleStats(list, d);
  return {
    expiries: { ms: e.ms, error: e.error, count: e.value?.length ?? 0, latest },
    contracts: { ms: c.ms, error: c.error, count: c.value?.contracts.length ?? 0 },
    candles: k ? { key: mid?.key, ms: k.ms, error: k.error, days: perDay } : null,
  };
}
