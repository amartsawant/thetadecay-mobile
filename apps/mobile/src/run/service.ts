// Starts the phone's strategy runner once the user is signed in, onboarded and has connected
// their data token. Demo mode has no server, so nothing runs there (the screens arrive in
// Phase 6). Stopped on sign-out; the outbox keeps anything unsent for the next start.
import type { Api } from '../api/client';
import { DEMO } from '../app/config';
import { indexedDbCache } from '../market/cache';
import { openMarket } from '../market/service';
import type { SecretStore } from '../native/secure';
import { openOutbox } from './outbox';
import { refreshRecent } from './recent';
import { createRunner, type Runner, type RunnerStatus } from './runner';

export async function startRunner(
  api: Api,
  store: SecretStore,
  onStatus: (s: RunnerStatus) => void,
): Promise<Runner | null> {
  if (DEMO) return null;
  const market = await openMarket(store, { onCandle: () => undefined });
  if (!market || market.demo) return null;
  const storage = indexedDbCache('optiq-runs');
  const outbox = await openOutbox(storage);
  const runner = createRunner({ api, source: market.source, outbox, onStatus });
  await runner.start();
  void refreshRecent(api.recentRecords, storage);
  return runner;
}
