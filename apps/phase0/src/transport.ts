// HTTP for the data source through Capacitor's native client, so requests leave from the
// phone's own network stack (no browser CORS rules, same as the real app will use).
import { CapacitorHttp } from '@capacitor/core';
import type { Transport } from '@optiq/adapters';
import { fromBase64 } from './native';

export const nativeTransport: Transport = {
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
    return { status: res.status, body: fromBase64(res.data) };
  },
};

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
