// The adapters package: market data sources behind one vendor-neutral interface.
export type { DataSource } from './source';
export * from './types';
export type { MasterSummary } from './upstox/master';
import type { DataSource } from './source';
import { createUpstoxSource, type UpstoxOptions } from './upstox/upstox-source';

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
