// What the server is told about this phone at sign-in: a random id made once per install
// (kept in secure storage), the platform and the app version. Nothing else.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { DeviceInfo } from '@optiq/shared';
import { indexedDbCache } from '../market/cache';
import { SECRET, type SecretStore } from './secure';

export async function installId(store: SecretStore): Promise<string> {
  const existing = await store.get(SECRET.installId);
  if (existing) return existing;
  const id = randomId();
  await store.set(SECRET.installId, id);
  return id;
}

/** crypto.randomUUID is missing from older Android WebViews, so fall back to random bytes. */
function randomId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function deviceInfo(store: SecretStore): Promise<DeviceInfo> {
  const appVersion = Capacitor.isNativePlatform() ? (await App.getInfo()).version : undefined;
  return {
    installId: await installId(store),
    platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
    ...(appVersion ? { appVersion } : {}),
  };
}

/**
 * Wipes every secret on this phone except the install id (sign-out, account deletion), and the
 * phone's copies of the user's records and unsent changes. On sign-out, unsent changes are lost;
 * the server keeps everything it already has.
 */
export async function wipeSecrets(store: SecretStore): Promise<void> {
  await clearPhoneCopies();
  const id = await store.get(SECRET.installId);
  await store.clear();
  if (id) await store.set(SECRET.installId, id);
}

async function clearPhoneCopies(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  for (const db of ['optiq-runs', 'optiq-market']) {
    const cache = indexedDbCache(db);
    const names = await cache.names().catch(() => [] as string[]);
    await Promise.all(names.map((n) => cache.remove(n).catch(() => undefined)));
  }
}
