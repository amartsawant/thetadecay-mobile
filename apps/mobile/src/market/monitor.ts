// The Data check's session monitor: follows the index and the strikes nearest the money on the
// nearest expiry, live and as completed 1-minute candles, and keeps the numbers the Phase 3
// gate asks for (gaps, reconnects, data used). Nothing here is shown to anyone but this user.
import { spotKey, type IndexCode, type OptionContract } from '@optiq/adapters';
import { istDate, istTime } from '@optiq/shared';
import { chainKeys, upcomingExpiries } from './chain';
import type { Market } from './service';

/** Strikes either side of the money the monitor follows: about ten options plus the index. */
export const MONITOR_WIDTH = 2;
const OWNER = 'data-check';

export type MonitorLog = { at: number; text: string };

export type Monitor = {
  index: IndexCode;
  expiry: string | null;
  contracts: OptionContract[];
  keys: string[];
  startedAt: number;
  log: MonitorLog[];
  stop: () => void;
};

/** A running log the screen shows and the report copies; the newest 200 lines are kept. */
export function createLog(now: () => number = Date.now): {
  lines: MonitorLog[];
  note: (text: string) => void;
} {
  const lines: MonitorLog[] = [];
  return {
    lines,
    note: (text) => {
      lines.push({ at: now(), text });
      if (lines.length > 200) lines.shift();
    },
  };
}

export async function startMonitor(
  market: Market,
  index: IndexCode,
  now: number,
  log: ReturnType<typeof createLog>,
): Promise<Monitor> {
  const { note } = log;
  const spot = spotKey(index);
  const { contracts, fromCache } = await market.source.optionContracts(index);
  note(`${contracts.length} contracts ${fromCache ? 'from today’s cache' : 'fetched'}`);
  const spotPaise = (await market.source.lastPrices([spot])).get(spot) ?? 0;
  const expiry = upcomingExpiries(contracts, istDate(now))[0] ?? null;
  const options =
    expiry && spotPaise > 0 ? chainKeys(contracts, expiry, spotPaise, MONITOR_WIDTH) : [];
  const keys = [spot, ...options];
  market.feed.want(OWNER, keys);
  market.feed.start();
  const stopFeedLog = market.feed.onChange(() => {
    const s = market.feed.stats();
    const last = log.lines.at(-1)?.text ?? '';
    if (!s.connected && s.lastClose && !last.startsWith('Live feed dropped')) {
      note(`Live feed dropped: ${s.lastClose}`);
    } else if (s.connected && last.startsWith('Live feed dropped')) {
      note('Live feed back');
    }
  });
  // Completed candles for the index and the two strikes nearest the money.
  const nearest = options.slice(Math.max(0, options.length / 2 - 1), options.length / 2 + 1);
  for (const k of [spot, ...nearest]) market.candles.track(k);
  market.candles.start();
  note(`Following ${keys.length} instruments${expiry ? `, expiry ${expiry}` : ''}`);
  return {
    index,
    expiry,
    contracts,
    keys,
    startedAt: now,
    log: log.lines,
    stop: () => {
      stopFeedLog();
      market.feed.release(OWNER);
      market.candles.stop();
      for (const k of [spot, ...nearest]) market.candles.untrack(k);
    },
  };
}

export const mb = (bytes: number): string => `${(bytes / 1_048_576).toFixed(2)} MB`;

export function reportText(market: Market, monitor: Monitor, now: number): string {
  const f = market.feed.stats();
  const c = market.candles.stats();
  const hours = Math.max((now - monitor.startedAt) / 3_600_000, 1 / 60);
  const down = f.outages.reduce((sum, o) => sum + ((o.to ?? now) - o.from), 0);
  return [
    `Optiq data check, ${istDate(now)} ${istTime(monitor.startedAt)} to ${istTime(now)} IST`,
    `Source: ${market.source.displayName}`,
    `Instruments: ${monitor.keys.length} (${monitor.index}${monitor.expiry ? `, ${monitor.expiry}` : ''})`,
    `Live: ${f.ticks} prices, ${mb(f.bytes)} (${mb(f.bytes / hours)} an hour)`,
    `Reconnects: ${f.reconnects}, down for ${Math.round(down / 1000)}s in ${f.outages.length} outage(s)`,
    `Candles: ${c.candles} received, ${c.missing} missing, ${c.errors} errors, ${c.requests} requests`,
    `Last candle delay: ${c.lastDelayMs === null ? 'none yet' : `${(c.lastDelayMs / 1000).toFixed(1)}s`}`,
    '',
    ...monitor.log.map((l) => `${istTime(l.at)} ${l.text}`),
  ].join('\n');
}
