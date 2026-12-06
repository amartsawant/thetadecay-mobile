// Made-up market data for demo mode, so the app can be tried with no data token (weekends,
// the emulator). Prices are a smooth random walk with option prices from Black-Scholes. Every
// screen that shows them says "Demo data". Never used when a real token is connected.
import {
  spotKey,
  type Candle,
  type DataSource,
  type IndexCode,
  type OptionContract,
} from '@optiq/adapters';
import { bsPrice, istDate, istInstant, standardSession } from '@optiq/shared';

const MINUTE = 60_000;
const BASE: Record<IndexCode, number> = { NIFTY: 24_500, BANKNIFTY: 52_000 };
const STEP: Record<IndexCode, number> = { NIFTY: 50, BANKNIFTY: 100 };
const LOT: Record<IndexCode, number> = { NIFTY: 75, BANKNIFTY: 35 };
const VOL = 0.13;

/** A repeatable wobble: the same minute always gives the same price. */
function spotAt(index: IndexCode, ms: number): number {
  const t = ms / MINUTE;
  const wave = Math.sin(t / 37) * 0.004 + Math.sin(t / 11) * 0.0015 + Math.sin(t / 3.1) * 0.0005;
  return Math.round(BASE[index] * (1 + wave) * 100) / 100;
}

function nextTuesdays(now: number, count: number): string[] {
  const out: string[] = [];
  for (let d = 0; out.length < count && d < 40; d += 1) {
    const day = istDate(now + d * 24 * 60 * MINUTE);
    if (new Date(`${day}T12:00:00+05:30`).getUTCDay() === 2) out.push(day);
  }
  return out;
}

function contractsFor(index: IndexCode, now: number): OptionContract[] {
  const atm = Math.round(BASE[index] / STEP[index]) * STEP[index];
  return nextTuesdays(now, 2).flatMap((expiry) =>
    Array.from({ length: 41 }, (_, i) => (atm + (i - 20) * STEP[index]) * 100).flatMap(
      (strikePaise) =>
        (['CE', 'PE'] as const).map((optionType) => ({
          key: `${index}:${expiry}:${strikePaise / 100}:${optionType}`,
          index,
          expiry,
          strikePaise,
          optionType,
          lotSize: LOT[index],
          tickSizePaise: 5,
          weekly: true,
        })),
    ),
  );
}

function priceAt(key: string, ms: number): number | null {
  const [index, expiry, strike, type] = key.split(':') as [IndexCode, string, string?, string?];
  if (!(index in BASE)) return null;
  if (expiry === 'SPOT') return spotAt(index, ms);
  if (!strike || (type !== 'CE' && type !== 'PE')) return null;
  const years = Math.max(
    (istInstant(expiry, '15:30') - ms) / (365 * 24 * 60 * MINUTE),
    1 / 365 / 24,
  );
  const p = bsPrice({
    kind: type,
    spot: spotAt(index, ms),
    strike: Number(strike),
    years,
    rate: 0.065,
    vol: VOL,
  });
  return Math.max(0.05, Math.round(p * 20) / 20);
}

function candlesBetween(key: string, from: number, to: number): Candle[] {
  const out: Candle[] = [];
  for (let d = from; d <= to; d += 24 * 60 * MINUTE) {
    const s = standardSession(istDate(d));
    if (!s.open) continue;
    for (let t = s.opensAt; t < s.closesAt && t + MINUTE <= to; t += MINUTE) {
      const o = priceAt(key, t);
      const c = priceAt(key, t + MINUTE - 1);
      if (o === null || c === null) continue;
      const mid = priceAt(key, t + MINUTE / 2) ?? o;
      out.push({
        startMs: t,
        openPaise: Math.round(o * 100),
        highPaise: Math.round(Math.max(o, c, mid) * 100),
        lowPaise: Math.round(Math.min(o, c, mid) * 100),
        closePaise: Math.round(c * 100),
        volume: 1000,
        oi: null,
      });
    }
  }
  return out;
}

export function createDemoSource(now: () => number = Date.now): DataSource {
  const paise = (key: string): number | null => {
    const p = priceAt(key, now());
    return p === null ? null : Math.round(p * 100);
  };
  return {
    displayName: 'Demo data',
    checkToken: async (index) => ({ spotPaise: paise(spotKey(index)) ?? 0 }),
    lastPrices: async (keys) =>
      new Map(
        keys.flatMap((k) => {
          const p = paise(k);
          return p === null ? [] : [[k, p] as const];
        }),
      ),
    optionContracts: async (index) => ({
      contracts: contractsFor(index, now()),
      skipped: 0,
      fromCache: false,
    }),
    masterSummary: async () => ({
      compressedBytes: 0,
      jsonBytes: 0,
      rows: 0,
      options: { NIFTY: 0, BANKNIFTY: 0 },
    }),
    intradayCandles: async (key) => {
      const t = now();
      const s = standardSession(istDate(t));
      return { candles: s.open ? candlesBetween(key, s.opensAt, t) : [], skipped: 0 };
    },
    historicalCandles: async (key, from, to) => ({
      candles: candlesBetween(key, istInstant(from, '00:00'), istInstant(to, '23:59')),
      skipped: 0,
    }),
    expiredExpiries: async () => [],
    expiredContracts: async () => ({ contracts: [], skipped: 0 }),
    expiredCandles: async () => ({ candles: [], skipped: 0 }),
    connectLive: async (keys, events) => {
      const subscribed = new Set(keys);
      const id = setInterval(() => {
        const t = now();
        const ticks = [...subscribed].flatMap((key) => {
          const p = paise(key);
          return p === null ? [] : [{ key, ltpPaise: p, exchangeTs: t }];
        });
        events.onMessageBytes(ticks.length * 40);
        if (ticks.length) events.onTicks(ticks);
      }, 1_000);
      return {
        subscribe: (more) => more.forEach((k) => subscribed.add(k)),
        unsubscribe: (less) => less.forEach((k) => subscribed.delete(k)),
        close: () => {
          clearInterval(id);
          events.onClose('closed');
        },
      };
    },
  };
}
