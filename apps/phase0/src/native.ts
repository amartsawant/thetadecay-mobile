// The small native plugin bundled in this test app (android/.../DeviceProbePlugin.java):
// keystore-backed secret storage, data and battery counters, and a native websocket.
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type DeviceStats = {
  /** Bytes this app has received and sent since boot (Android TrafficStats). */
  rxBytes: number;
  txBytes: number;
  batteryPct: number;
  charging: boolean;
  powerSave: boolean;
  ignoringBatteryOptimizations: boolean;
  sdk: number;
  model: string;
};

export type SocketEvent =
  | { id: string; type: 'open' }
  | { id: string; type: 'message'; base64: string }
  | { id: string; type: 'close'; detail: string };

type DeviceProbePlugin = {
  secretSet: (o: { name: string; value: string }) => Promise<void>;
  secretGet: (o: { name: string }) => Promise<{ value: string | null }>;
  secretRemove: (o: { name: string }) => Promise<void>;
  stats: () => Promise<DeviceStats>;
  /** `id` is chosen by the caller so no event can arrive before the caller knows it. */
  socketOpen: (o: { id: string; url: string }) => Promise<void>;
  socketSend: (o: { id: string; base64: string }) => Promise<void>;
  socketClose: (o: { id: string }) => Promise<void>;
  addListener: (event: 'socket', fn: (e: SocketEvent) => void) => Promise<PluginListenerHandle>;
};

export const DeviceProbe = registerPlugin<DeviceProbePlugin>('DeviceProbe');

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}
