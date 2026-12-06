// What the server is told about this phone at sign-in: a random id made once per install
// (kept in secure storage), the platform and the app version. Nothing else.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { DeviceInfo } from '@optiq/shared';
import { SECRET, type SecretStore } from './secure';

export async function installId(store: SecretStore): Promise<string> {
  const existing = await store.get(SECRET.installId);
  if (existing) return existing;
  const id = crypto.randomUUID();
  await store.set(SECRET.installId, id);
  return id;
}

export async function deviceInfo(store: SecretStore): Promise<DeviceInfo> {
  const appVersion = Capacitor.isNativePlatform() ? (await App.getInfo()).version : undefined;
  return {
    installId: await installId(store),
    platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
    ...(appVersion ? { appVersion } : {}),
  };
}

/** Wipes every secret on this phone except the install id (sign-out, account deletion). */
export async function wipeSecrets(store: SecretStore): Promise<void> {
  const id = await store.get(SECRET.installId);
  await store.clear();
  if (id) await store.set(SECRET.installId, id);
}
