// The adapters package: market data sources behind one vendor-neutral interface.
export type { DataSource } from './source';
export * from './types';
export { candleProblems, checkSource, nearStrikes, type ContractCheck } from './contract';
export type { MasterSummary } from './upstox/master';
import type { DataSource } from './source';
import { createUpstoxSource, type UpstoxOptions } from './upstox/upstox-source';
import { tokenExpiresOn } from './upstox/token';

/** The providers the app can choose from, by a neutral id. */
export type ProviderId = 'primary';

export function createDataSource(_provider: ProviderId, options: UpstoxOptions): DataSource {
  return createUpstoxSource(options);
}

/** Where a user creates their read-only data token, shown on the connect screen. */
export const TOKEN_HELP = {
  providerName: 'Upstox',
  tokenName: 'Analytics token',
} as const;

/** The IST date the user's data token stops working, read from the token itself, or null. */
export function dataTokenExpiresOn(_provider: ProviderId, token: string): string | null {
  return tokenExpiresOn(token);
}
