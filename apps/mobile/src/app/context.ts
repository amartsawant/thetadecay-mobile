// What every screen needs: the server client, secure storage, and a way to tell the app that
// the account changed (signed in, onboarded, connected, signed out) so it picks the next step.
import { createContext, useContext } from 'react';
import type { Api } from '../api/client';
import type { SecretStore } from '../native/secure';
import type { RunnerStatus } from '../run/runner';

export type AppServices = {
  api: Api;
  store: SecretStore;
  /** Reload the account from the server and move to the right step. */
  reload: () => Promise<void>;
  /** Whether this phone runs the user's strategies now (Phase 4). */
  runStatus: RunnerStatus;
  /** Take over running from another phone. */
  runHere: () => void;
};

export const AppContext = createContext<AppServices | null>(null);

export function useApp(): AppServices {
  const services = useContext(AppContext);
  if (!services) throw new Error('useApp outside AppContext');
  return services;
}
