// The day's option contract list, kept in the phone's plain cache so the app fetches it once a
// trading day instead of on every start. Only the fields the app uses are stored. The list is
// not secret; the token is never written here.
import type { DataCache, IndexCode, OptionContract, Transport } from '../types';
import { emptyKeyMap, fetchContractRows, parseContracts, type KeyMap } from './contracts';

const PREFIX = 'contracts.v1.';
const KEEP = [
  'instrument_key',
  'expiry',
  'strike_price',
  'instrument_type',
  'lot_size',
  'tick_size',
  'weekly',
] as const;

export const contractCacheName = (index: IndexCode, istDay: string): string =>
  `${PREFIX}${index}.${istDay}`;

function slim(rows: unknown[]): unknown[] {
  return rows.map((row) => {
    if (typeof row !== 'object' || row === null) return row;
    const r = row as Record<string, unknown>;
    return Object.fromEntries(KEEP.filter((k) => k in r).map((k) => [k, r[k]]));
  });
}

export type CachedContracts = { contracts: OptionContract[]; skipped: number; fromCache: boolean };

/**
 * Today's contracts for an index: from the cache when it holds today's list, otherwise fetched
 * and cached. Older days' lists are removed. A broken cache entry is ignored and refetched.
 */
export async function contractsForDay(opts: {
  transport: Transport;
  token: string;
  index: IndexCode;
  istDay: string;
  keys: KeyMap;
  cache?: DataCache;
}): Promise<CachedContracts> {
  const { cache, index, istDay, keys } = opts;
  const name = contractCacheName(index, istDay);
  if (cache) {
    const raw = await cache.read(name).catch(() => null);
    if (raw) {
      try {
        const scratch = emptyKeyMap();
        const parsed = parseContracts({ data: JSON.parse(raw) as unknown }, index, scratch);
        if (parsed.contracts.length > 0) {
          for (const [k, v] of scratch.toVendor) keys.toVendor.set(k, v);
          for (const [k, v] of scratch.toApp) keys.toApp.set(k, v);
          return { ...parsed, fromCache: true };
        }
      } catch {
        // fall through and fetch a fresh list
      }
    }
  }
  const rows = await fetchContractRows(opts.transport, opts.token, index);
  const parsed = parseContracts({ data: rows }, index, keys);
  if (cache && parsed.contracts.length > 0) {
    await cache.write(name, JSON.stringify(slim(rows))).catch(() => undefined);
    const old = await cache.names().catch(() => [] as string[]);
    const stale = old.filter((n) => n.startsWith(`${PREFIX}${index}.`) && n !== name);
    await Promise.all(stale.map((n) => cache.remove(n).catch(() => undefined)));
  }
  return { ...parsed, fromCache: false };
}
