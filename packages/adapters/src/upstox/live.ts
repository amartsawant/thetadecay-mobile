// The Upstox live price feed (V3 websocket) in LTPC mode: last traded price only, for the
// instruments on screen and open legs. Read-only: there is no order code here.
import { z } from 'zod';
import {
  SourceError,
  toPaise,
  type LiveConnection,
  type LiveEvents,
  type OpenSocket,
  type PriceTick,
  type Transport,
} from '../types';
import type { KeyMap } from './contracts';
import { decodeFeedResponse, type RawFeed, type RawFeedResponse } from './feed-proto';
import { getJson } from './http';

const AUTHORIZE_PATH = '/v3/feed/market-data-feed/authorize';
/** Keys per subscribe message, well under Upstox's limits. */
const CHUNK = 100;

const authorizeResponse = z.object({
  data: z.union([
    z.object({ authorizedRedirectUri: z.string() }),
    z.object({ authorized_redirect_uri: z.string() }),
  ]),
});

async function feedUrl(transport: Transport, token: string): Promise<string> {
  const body = await getJson(transport, token, AUTHORIZE_PATH, 'live feed authorisation');
  const parsed = authorizeResponse.safeParse(body);
  if (!parsed.success) throw new SourceError('live feed authorisation: unexpected shape', null);
  const data = parsed.data.data;
  return 'authorizedRedirectUri' in data
    ? data.authorizedRedirectUri
    : data.authorized_redirect_uri;
}

function ltpcOf(feed: RawFeed): { ltp?: number; ltt?: number } | undefined {
  return (
    feed.ltpc ??
    feed.firstLevelWithGreeks?.ltpc ??
    feed.fullFeed?.marketFF?.ltpc ??
    feed.fullFeed?.indexFF?.ltpc
  );
}

/** Price ticks for known instruments; anything else in the message is ignored. */
export function ticksFrom(response: RawFeedResponse, keys: KeyMap): PriceTick[] {
  const out: PriceTick[] = [];
  for (const [vendorKey, feed] of Object.entries(response.feeds ?? {})) {
    const key = keys.toApp.get(vendorKey);
    const ltpc = ltpcOf(feed);
    if (!key || !ltpc || typeof ltpc.ltp !== 'number' || !ltpc.ltt || ltpc.ltt <= 0) continue;
    out.push({ key, ltpPaise: toPaise(ltpc.ltp), exchangeTs: ltpc.ltt });
  }
  return out;
}

/** Connects and subscribes `appKeys` in LTPC mode. Resolves once the socket is open. */
export async function connectLive(
  transport: Transport,
  token: string,
  openSocket: OpenSocket,
  keys: KeyMap,
  appKeys: readonly string[],
  events: LiveEvents,
): Promise<LiveConnection> {
  const url = await feedUrl(transport, token);
  const vendorKeys = appKeys.flatMap((k) => keys.toVendor.get(k) ?? []);
  return new Promise<LiveConnection>((resolve, reject) => {
    let opened = false;
    const send = (method: 'sub' | 'unsub', keysToSend: readonly string[]): void => {
      for (let i = 0; i < keysToSend.length; i += CHUNK) {
        const message = {
          guid: `${method}-${Date.now()}-${i}`,
          method,
          data: { mode: 'ltpc', instrumentKeys: keysToSend.slice(i, i + CHUNK) },
        };
        // Upstox wants the subscribe request as a binary frame.
        socket.send(new TextEncoder().encode(JSON.stringify(message)));
      }
    };
    const toVendor = (list: readonly string[]): string[] =>
      list.flatMap((k) => keys.toVendor.get(k) ?? []);
    const socket = openSocket(url, {
      onOpen: () => {
        opened = true;
        send('sub', vendorKeys);
        resolve({
          subscribe: (more) => send('sub', toVendor(more)),
          unsubscribe: (less) => send('unsub', toVendor(less)),
          close: () => socket.close(),
        });
      },
      onMessage: (data) => {
        events.onMessageBytes(data.byteLength);
        let decoded: RawFeedResponse;
        try {
          decoded = decodeFeedResponse(data);
        } catch {
          return;
        }
        const status = decoded.marketInfo?.segmentStatus;
        if (status) events.onMarketStatus(status);
        const ticks = ticksFrom(decoded, keys);
        if (ticks.length) events.onTicks(ticks);
      },
      onClose: (detail) => {
        if (!opened) reject(new SourceError(`live feed did not open: ${detail}`, null));
        else events.onClose(detail);
      },
    });
  });
}
