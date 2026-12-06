// Builds the Upstox data source. Read-only: the Analytics token can only read market data,
// and nothing here can place an order.
import type { DataSource } from '../source';
import { SourceError, spotKey, type IndexCode, type OpenSocket, type Transport } from '../types';
import { intradayCandles, historicalCandles, expiredCandles } from './candles';
import {
  emptyKeyMap,
  expiredContracts,
  expiredExpiries,
  optionContracts,
  UNDERLYING,
  type KeyMap,
} from './contracts';
import { connectLive } from './live';
import { masterSummary } from './master';
import { lastPrices } from './quotes';

export type UpstoxOptions = { token: string; transport: Transport; openSocket: OpenSocket };

function withSpots(keys: KeyMap): KeyMap {
  for (const index of Object.keys(UNDERLYING) as IndexCode[]) {
    keys.toVendor.set(spotKey(index), UNDERLYING[index]);
    keys.toApp.set(UNDERLYING[index], spotKey(index));
  }
  return keys;
}

export function createUpstoxSource({ token, transport, openSocket }: UpstoxOptions): DataSource {
  const live = withSpots(emptyKeyMap());
  const expired = emptyKeyMap();

  function vendor(map: KeyMap, appKey: string): string {
    const key = map.toVendor.get(appKey);
    if (!key) throw new SourceError(`unknown instrument ${appKey}; load its contracts first`, null);
    return key;
  }

  return {
    displayName: 'Upstox',
    async checkToken(index) {
      const prices = await lastPrices(transport, token, [UNDERLYING[index]]);
      const spotPaise = prices.get(UNDERLYING[index]);
      if (spotPaise === undefined)
        throw new SourceError('token check: no index price returned', null);
      return { spotPaise };
    },
    async lastPrices(appKeys) {
      const byVendor = await lastPrices(
        transport,
        token,
        appKeys.map((k) => vendor(live, k)),
      );
      const out = new Map<string, number>();
      for (const [v, paise] of byVendor) {
        const app = live.toApp.get(v);
        if (app) out.set(app, paise);
      }
      return out;
    },
    optionContracts: (index) => optionContracts(transport, token, index, live),
    masterSummary: () => masterSummary(transport),
    intradayCandles: async (appKey) => intradayCandles(transport, token, vendor(live, appKey)),
    historicalCandles: async (appKey, from, to) =>
      historicalCandles(transport, token, vendor(live, appKey), from, to),
    expiredExpiries: (index) => expiredExpiries(transport, token, index),
    expiredContracts: (index, expiry) => expiredContracts(transport, token, index, expiry, expired),
    expiredCandles: async (appKey, from, to) =>
      expiredCandles(transport, token, vendor(expired, appKey), from, to),
    connectLive: (appKeys, events) =>
      connectLive(transport, token, openSocket, live, appKeys, events),
  };
}
