// The adapter contract: what every data source must do, checked the same way in CI (against
// saved responses) and on a phone (against the real provider, from the Data check screen).
// Each check reports what it saw; nothing here guesses a missing value.
import type { DataSource } from './source';
import { spotKey, type Candle, type IndexCode, type OptionContract, type PriceTick } from './types';

export type ContractCheck = { name: string; ok: boolean; detail: string };

export type ContractOptions = {
  index: IndexCode;
  now: number;
  /** Also open the live feed and wait this long for a price; 0 skips the live check. */
  liveWaitMs?: number;
  /** For the live check: resolves after ms (a timer on the phone, instant in tests). */
  sleep?: (ms: number) => Promise<void>;
};

const MINUTE = 60_000;
const istDay = (ms: number): string => new Date(ms + 330 * MINUTE).toISOString().slice(0, 10);

/** Problems in a candle list: order, minute alignment, duplicates and OHLC sense. */
export function candleProblems(candles: readonly Candle[]): string[] {
  const out: string[] = [];
  candles.forEach((c, i) => {
    if (c.startMs % MINUTE !== 0) out.push(`candle ${i} does not start on a minute`);
    if (i > 0 && c.startMs <= (candles[i - 1]?.startMs ?? 0)) out.push(`candle ${i} out of order`);
    const lo = Math.min(c.openPaise, c.closePaise);
    const hi = Math.max(c.openPaise, c.closePaise);
    if (c.lowPaise > lo || c.highPaise < hi)
      out.push(`candle ${i} has low/high outside open/close`);
    if (c.lowPaise <= 0) out.push(`candle ${i} has a price of zero or less`);
  });
  return out.slice(0, 5);
}

/** The nearest expiry's strikes closest to the spot, with both sides listed. */
export function nearStrikes(
  contracts: readonly OptionContract[],
  spotPaise: number,
  today: string,
  count: number,
): OptionContract[] {
  const expiry = [...new Set(contracts.map((c) => c.expiry))].filter((e) => e >= today).sort()[0];
  const ofExpiry = contracts.filter((c) => c.expiry === expiry);
  const strikes = [...new Set(ofExpiry.map((c) => c.strikePaise))]
    .sort((a, b) => Math.abs(a - spotPaise) - Math.abs(b - spotPaise))
    .slice(0, count);
  return ofExpiry.filter((c) => strikes.includes(c.strikePaise));
}

async function attempt(
  name: string,
  run: () => Promise<{ ok: boolean; detail: string }>,
): Promise<ContractCheck> {
  try {
    return { name, ...(await run()) };
  } catch (e) {
    return { name, ok: false, detail: e instanceof Error ? e.message : 'failed' };
  }
}

export async function checkSource(
  source: DataSource,
  opts: ContractOptions,
): Promise<ContractCheck[]> {
  const { index, now } = opts;
  const today = istDay(now);
  const spot = spotKey(index);
  const checks: ContractCheck[] = [];
  let spotPaise = 0;
  let contracts: OptionContract[] = [];

  checks.push(
    await attempt('Token works', async () => {
      spotPaise = (await source.checkToken(index)).spotPaise;
      return { ok: spotPaise > 0, detail: `${index} at ₹${(spotPaise / 100).toFixed(2)}` };
    }),
  );

  checks.push(
    await attempt('Option contracts', async () => {
      const res = await source.optionContracts(index);
      contracts = res.contracts;
      const future = contracts.filter((c) => c.expiry >= today);
      const badLots = contracts.filter((c) => c.lotSize <= 0 || c.strikePaise <= 0).length;
      const ok =
        future.length > 0 && badLots === 0 && res.skipped <= Math.ceil(contracts.length / 100);
      const where = res.fromCache ? 'from today’s cache' : 'fetched';
      return {
        ok,
        detail: `${contracts.length} contracts (${where}), ${res.skipped} skipped, ${badLots} bad`,
      };
    }),
  );

  const near = spotPaise > 0 ? nearStrikes(contracts, spotPaise, today, 2) : [];
  checks.push(
    await attempt('Last prices', async () => {
      const keys = [spot, ...near.map((c) => c.key)];
      const prices = await source.lastPrices(keys);
      const missing = keys.filter((k) => !prices.has(k));
      return {
        ok: near.length > 0 && missing.length === 0,
        detail: missing.length ? `missing ${missing.join(', ')}` : `${prices.size} prices`,
      };
    }),
  );

  checks.push(
    await attempt('Today’s 1-minute candles', async () => {
      const { candles, skipped } = await source.intradayCandles(spot);
      const problems = candleProblems(candles);
      const notToday = candles.filter((c) => istDay(c.startMs) !== today).length;
      return {
        ok: problems.length === 0 && notToday === 0,
        detail: problems[0] ?? `${candles.length} candles, ${skipped} skipped`,
      };
    }),
  );

  checks.push(
    await attempt('Past days’ 1-minute candles', async () => {
      const from = istDay(now - 7 * 24 * 60 * MINUTE);
      const to = istDay(now - 24 * 60 * MINUTE);
      const { candles, skipped } = await source.historicalCandles(spot, from, to);
      const problems = candleProblems(candles);
      return {
        ok: candles.length > 0 && problems.length === 0,
        detail: problems[0] ?? `${candles.length} candles, ${skipped} skipped`,
      };
    }),
  );

  if (opts.liveWaitMs && opts.sleep) {
    const wait = opts.liveWaitMs;
    const sleep = opts.sleep;
    checks.push(
      await attempt('Live prices', async () => {
        const ticks: PriceTick[] = [];
        let bytes = 0;
        const conn = await source.connectLive([spot, ...near.map((c) => c.key)], {
          onTicks: (t) => ticks.push(...t),
          onMarketStatus: () => undefined,
          onMessageBytes: (n) => {
            bytes += n;
          },
          onClose: () => undefined,
        });
        await sleep(wait);
        conn.close();
        const keys = new Set(ticks.map((t) => t.key)).size;
        return {
          ok: ticks.length > 0,
          detail: `${ticks.length} prices for ${keys} instruments, ${bytes} bytes in ${wait / 1000}s`,
        };
      }),
    );
  }
  return checks;
}
