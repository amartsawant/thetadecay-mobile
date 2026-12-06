// The Upstox instrument master: a gzipped JSON list of every NSE instrument. Phase 0 measures
// its size and parse time on a phone, to decide between it and the smaller option contract
// endpoint for the real app.
import { SourceError, type IndexCode, type Transport } from '../types';
import { UNDERLYING } from './contracts';

export const MASTER_URL = 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz';

export type MasterSummary = {
  compressedBytes: number;
  jsonBytes: number;
  rows: number;
  /** Option contracts per index found in the file. */
  options: Record<IndexCode, number>;
};

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function masterSummary(transport: Transport): Promise<MasterSummary> {
  let result;
  try {
    result = await transport.getBytes(MASTER_URL);
  } catch {
    throw new SourceError('instrument master: network error', null);
  }
  if (result.status !== 200 || !result.body) {
    throw new SourceError(`instrument master: HTTP ${result.status}`, result.status);
  }
  const text = await gunzip(result.body);
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) throw new SourceError('instrument master: not a list', null);
  const options: Record<IndexCode, number> = { NIFTY: 0, BANKNIFTY: 0 };
  for (const row of rows as Record<string, unknown>[]) {
    const type = row.instrument_type;
    if (row.segment !== 'NSE_FO' || (type !== 'CE' && type !== 'PE')) continue;
    for (const index of Object.keys(UNDERLYING) as IndexCode[]) {
      if (row.underlying_key === UNDERLYING[index]) options[index] += 1;
    }
  }
  return {
    compressedBytes: result.body.byteLength,
    jsonBytes: text.length,
    rows: rows.length,
    options,
  };
}
