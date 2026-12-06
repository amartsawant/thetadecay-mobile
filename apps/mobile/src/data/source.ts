// The market-data source on the phone, through the adapter (the only place that knows the
// provider). HTTP goes through Capacitor's native client; the live feed uses the webview's
// socket. The token is read from secure storage and passed only to the adapter.
import { CapacitorHttp } from '@capacitor/core';
import {
  createDataSource,
  type DataCache,
  type DataSource,
  type OpenSocket,
  type Transport,
} from '@optiq/adapters';

const transport: Transport = {
  async getJson(url, headers) {
    const res = await CapacitorHttp.get({
      url,
      headers,
      responseType: 'json',
      connectTimeout: 15_000,
      readTimeout: 30_000,
    });
    const body: unknown = typeof res.data === 'string' ? safeJson(res.data) : res.data;
    return { status: res.status, body };
  },
  async getBytes(url) {
    const res = await CapacitorHttp.get({
      url,
      responseType: 'arraybuffer',
      connectTimeout: 15_000,
      readTimeout: 180_000,
    });
    if (typeof res.data !== 'string') return { status: res.status, body: null };
    const s = atob(res.data);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return { status: res.status, body: out };
  },
};

const openSocket: OpenSocket = (url, events) => {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  let closed = false;
  const once = (detail: string): void => {
    if (closed) return;
    closed = true;
    events.onClose(detail);
  };
  ws.onopen = () => events.onOpen();
  ws.onmessage = (e: MessageEvent) => {
    if (e.data instanceof ArrayBuffer) events.onMessage(new Uint8Array(e.data));
  };
  ws.onerror = () => once('connection error');
  ws.onclose = (e) => once(`closed (code ${e.code})`);
  return { send: (d) => ws.send(d), close: () => ws.close() };
};

/** `cache` keeps the day's contract list on the phone (not secret; never the token). */
export function dataSourceFor(token: string, cache?: DataCache): DataSource {
  return createDataSource('primary', { token, transport, openSocket, cache });
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
