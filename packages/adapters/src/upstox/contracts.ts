// Option contracts from Upstox: live ones from the option contract endpoint, expired ones from
// the expired-instruments endpoints (an Upstox Plus feature; Phase 0 checks whether the
// Analytics token reaches them). Upstox keys never leave this adapter: callers get app keys.
import { z } from 'zod';
import {
  optionKey,
  SourceError,
  type IndexCode,
  type OptionContract,
  type Transport,
} from '../types';
import { enc, getJson } from './http';

/** The Upstox underlying for each index. */
export const UNDERLYING: Readonly<Record<IndexCode, string>> = {
  NIFTY: 'NSE_INDEX|Nifty 50',
  BANKNIFTY: 'NSE_INDEX|Nifty Bank',
};

const contractRow = z.object({
  instrument_key: z.string(),
  expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  strike_price: z.number().positive(),
  instrument_type: z.enum(['CE', 'PE']),
  lot_size: z.number().int().positive(),
  // ASSUMPTION to confirm in Phase 0: tick size is in paise (5 means ₹0.05).
  tick_size: z.number().positive(),
  weekly: z.boolean().optional(),
});

const listResponse = z.object({ data: z.array(z.unknown()) });

/** Two-way map between app keys and Upstox keys. */
export type KeyMap = { toVendor: Map<string, string>; toApp: Map<string, string> };

export const emptyKeyMap = (): KeyMap => ({ toVendor: new Map(), toApp: new Map() });

/** Parses contract rows, skipping any that fail; fills `keys` with each one's mapping. */
export function parseContracts(
  body: unknown,
  index: IndexCode,
  keys: KeyMap,
): { contracts: OptionContract[]; skipped: number } {
  const list = listResponse.safeParse(body);
  if (!list.success) throw new SourceError('option contracts: unexpected response shape', null);
  const contracts: OptionContract[] = [];
  let skipped = 0;
  for (const raw of list.data.data) {
    const row = contractRow.safeParse(raw);
    if (!row.success) {
      skipped += 1;
      continue;
    }
    const r = row.data;
    const strikePaise = Math.round(r.strike_price * 100);
    const key = optionKey(index, r.expiry, strikePaise, r.instrument_type);
    keys.toVendor.set(key, r.instrument_key);
    keys.toApp.set(r.instrument_key, key);
    contracts.push({
      key,
      index,
      expiry: r.expiry,
      strikePaise,
      optionType: r.instrument_type,
      lotSize: r.lot_size,
      tickSizePaise: Math.round(r.tick_size),
      weekly: r.weekly ?? null,
    });
  }
  return { contracts, skipped };
}

/** The raw contract rows for an index (all expiries), straight from the response. */
export async function fetchContractRows(
  transport: Transport,
  token: string,
  index: IndexCode,
): Promise<unknown[]> {
  const body = await getJson(
    transport,
    token,
    `/v2/option/contract?instrument_key=${enc(UNDERLYING[index])}`,
    'option contracts',
  );
  const list = listResponse.safeParse(body);
  if (!list.success) throw new SourceError('option contracts: unexpected response shape', null);
  return list.data.data;
}

const expiriesResponse = z.object({ data: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) });

/** Expiry dates of expired contracts for an index, oldest first. */
export async function expiredExpiries(
  transport: Transport,
  token: string,
  index: IndexCode,
): Promise<string[]> {
  const body = await getJson(
    transport,
    token,
    `/v2/expired-instruments/expiries?instrument_key=${enc(UNDERLYING[index])}`,
    'expired expiries',
  );
  const parsed = expiriesResponse.safeParse(body);
  if (!parsed.success) throw new SourceError('expired expiries: unexpected response shape', null);
  return [...parsed.data.data].sort();
}

/** Option contracts of one expired expiry. */
export async function expiredContracts(
  transport: Transport,
  token: string,
  index: IndexCode,
  expiry: string,
  keys: KeyMap,
): Promise<{ contracts: OptionContract[]; skipped: number }> {
  const body = await getJson(
    transport,
    token,
    `/v2/expired-instruments/option/contract?instrument_key=${enc(UNDERLYING[index])}&expiry_date=${expiry}`,
    'expired contracts',
  );
  return parseContracts(body, index, keys);
}
