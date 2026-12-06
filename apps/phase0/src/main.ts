// Phase 0 test app: one screen of one-tap checks. Reads market data with the user's own
// read-only token; never places orders. Results are saved on the phone and exported by hand.
import { BackgroundRunner } from '@capacitor/background-runner';
import { createDataSource, TOKEN_HELP, type DataSource } from '@optiq/adapters';
import {
  candlesCheck,
  completenessProbe,
  contractsCheck,
  expiredCheck,
  pickInstruments,
  tokenCheck,
  type Picked,
} from './checks';
import { DeviceProbe } from './native';
import { startSession, type SessionView } from './session';
import { socketFor, type SocketKind } from './sockets';
import { exportAll, listSaved, save } from './store';
import { istDate } from './time';
import { nativeTransport } from './transport';
import { $, renderShell, show } from './view';

const SECRET = 'dataToken';
let picked: Picked | null = null;
let session: { stop: () => Promise<void> } | null = null;

async function source(kind: SocketKind = 'webview'): Promise<DataSource> {
  const { value } = await DeviceProbe.secretGet({ name: SECRET });
  if (!value)
    throw new Error(`Save your ${TOKEN_HELP.providerName} ${TOKEN_HELP.tokenName} first.`);
  return createDataSource('primary', {
    token: value,
    transport: nativeTransport,
    openSocket: socketFor(kind),
  });
}

async function ensurePicked(src: DataSource): Promise<Picked> {
  if (picked) return picked;
  const { spotPaise } = await src.checkToken('NIFTY');
  const { contracts } = await src.optionContracts('NIFTY');
  picked = pickInstruments(contracts, spotPaise, istDate(Date.now()));
  return picked;
}

/** Runs a check, shows its result and saves it. */
async function run(kind: string, fn: () => Promise<unknown>): Promise<void> {
  show(`Running ${kind}…`);
  try {
    const result = await fn();
    await save(kind, result);
    show(result);
  } catch (e) {
    show(`${kind} failed: ${e instanceof Error ? e.message : 'error'}`);
  }
}

async function refreshTokenStatus(): Promise<void> {
  const { value } = await DeviceProbe.secretGet({ name: SECRET }).catch(() => ({ value: null }));
  $('token-status').textContent = value
    ? 'A token is saved in this phone’s keystore.'
    : 'No token saved yet.';
}

function sessionStatus(v: SessionView): void {
  $('session-status').textContent =
    `${v.running ? 'Running' : 'Stopped'} · ${v.instruments} instruments · ${v.messages} messages · ` +
    `${Math.round(v.bytes / 1024)} KB · ${v.reconnects} reconnects · last tick ${v.lastTickAt ? new Date(v.lastTickAt).toLocaleTimeString() : 'none'}`;
  $('session-log').textContent = v.log
    .map((e) => `${new Date(e.at).toLocaleTimeString()} ${e.what}`)
    .join('\n');
  ($('session-start') as HTMLButtonElement).disabled = v.running;
  ($('session-stop') as HTMLButtonElement).disabled = !v.running;
}

function wire(): void {
  $('token-save').onclick = async () => {
    const input = $('token-input') as HTMLInputElement;
    const value = input.value.trim();
    input.value = '';
    if (!value) return;
    await DeviceProbe.secretSet({ name: SECRET, value });
    picked = null;
    await refreshTokenStatus();
    await run('token', async () => tokenCheck(await source()));
  };
  $('token-remove').onclick = async () => {
    await DeviceProbe.secretRemove({ name: SECRET });
    picked = null;
    await refreshTokenStatus();
  };
  $('token-test').onclick = () => run('token', async () => tokenCheck(await source()));
  $('stats').onclick = () => run('device', () => DeviceProbe.stats());
  $('check-contracts').onclick = () =>
    run('contracts', async () => {
      const src = await source();
      const { result, contracts } = await contractsCheck(src);
      const { spotPaise } = await src.checkToken('NIFTY');
      picked = pickInstruments(contracts, spotPaise, istDate(Date.now()));
      return { ...(result as object), picked };
    });
  $('check-candles').onclick = () =>
    run('candles', async () => {
      const src = await source();
      return candlesCheck(src, await ensurePicked(src));
    });
  $('check-expired').onclick = () => run('expired', async () => expiredCheck(await source()));
  $('check-complete').onclick = () =>
    run('completeness', async () => {
      const src = await source();
      return completenessProbe(src, (await ensurePicked(src)).keys);
    });
  $('session-start').onclick = async () => {
    try {
      const kind = ($('socket-kind') as HTMLSelectElement).value as SocketKind;
      const src = await source(kind);
      session = startSession(src, (await ensurePicked(src)).keys, kind, sessionStatus);
    } catch (e) {
      show(`Session failed to start: ${e instanceof Error ? e.message : 'error'}`);
    }
  };
  $('session-stop').onclick = async () => {
    await session?.stop();
    session = null;
  };
  $('background').onclick = () =>
    run('background', async () => {
      const r: unknown = await BackgroundRunner.dispatchEvent({
        label: 'app.phase0.datatest.check',
        event: 'readRuns',
        details: {},
      });
      const stats = await DeviceProbe.stats().catch(() => null);
      return {
        runs: (r as { runs?: unknown[] })?.runs ?? [],
        powerSaveNow: stats?.powerSave ?? null,
      };
    });
  $('export').onclick = async () => {
    try {
      const stats = await DeviceProbe.stats().catch(() => null);
      const n = await exportAll({ device: stats && { model: stats.model, sdk: stats.sdk } });
      show(`Exported ${n} saved results.`);
    } catch (e) {
      show(`Export failed: ${e instanceof Error ? e.message : 'error'}`);
    }
  };
  $('saved').onclick = async () => show(await listSaved());
}

renderShell(TOKEN_HELP);
wire();
void refreshTokenStatus();
