// The app's secret storage: the user's market-data token, the app's sign-in tokens and the
// install id. On a phone it is the SecureStore plugin (android/.../SecureStorePlugin.java),
// encrypted with a key in the Android Keystore. In a desktop browser (development only) it is
// memory, which forgets everything on reload: never web storage (hard rule).
import { Capacitor, registerPlugin } from '@capacitor/core';

export type SecretStore = {
  get: (name: string) => Promise<string | null>;
  set: (name: string, value: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
  /** Wipes every secret: used on sign-out and account deletion. */
  clear: () => Promise<void>;
};

type SecureStorePlugin = {
  get: (o: { name: string }) => Promise<{ value: string | null }>;
  set: (o: { name: string; value: string }) => Promise<void>;
  remove: (o: { name: string }) => Promise<void>;
  clear: () => Promise<void>;
};

export function memorySecretStore(): SecretStore {
  const values = new Map<string, string>();
  return {
    get: async (name) => values.get(name) ?? null,
    set: async (name, value) => {
      values.set(name, value);
    },
    remove: async (name) => {
      values.delete(name);
    },
    clear: async () => values.clear(),
  };
}

function keystoreSecretStore(): SecretStore {
  const plugin = registerPlugin<SecureStorePlugin>('SecureStore');
  return {
    get: async (name) => (await plugin.get({ name })).value,
    set: (name, value) => plugin.set({ name, value }),
    remove: (name) => plugin.remove({ name }),
    clear: () => plugin.clear(),
  };
}

export const secrets: SecretStore = Capacitor.isNativePlatform()
  ? keystoreSecretStore()
  : memorySecretStore();

/** The names used in the store, in one place. */
export const SECRET = {
  dataToken: 'data.token',
  session: 'optiq.session',
  installId: 'optiq.install',
  connectSkipped: 'optiq.onboarding.connect-skipped',
  notificationsAsked: 'optiq.onboarding.notifications-asked',
} as const;
