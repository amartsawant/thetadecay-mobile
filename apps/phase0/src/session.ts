// Records a live market session: 1-minute bars built from live ticks, message and byte counts,
// reconnects, app foreground/background changes, and data and battery readings every 5 minutes.
import type { DataSource, LiveConnection } from '@optiq/adapters';
import { addTicks, serialiseBook, type BarBook } from './minute-bars';
import { DeviceProbe, type DeviceStats } from './native';
import type { SocketKind } from './sockets';
import { save } from './store';
import { istDate, istMinuteOfDay } from './time';

const SNAPSHOT_MS = 5 * 60_000;
/** Stops by itself at 15:31 IST, after the last candle of the day has closed. */
const AUTO_STOP_MINUTE = 15 * 60 + 31;

type Event = { at: number; what: string };

export type SessionView = {
  running: boolean;
  messages: number;
  bytes: number;
  reconnects: number;
  lastTickAt: number | null;
  instruments: number;
  log: Event[];
};

export function startSession(
  source: DataSource,
  keys: readonly string[],
  kind: SocketKind,
  onChange: (v: SessionView) => void,
): { stop: () => Promise<void> } {
  const startedAt = Date.now();
  // A session started after the close (to test connecting) is stopped by hand.
  const autoStop = istMinuteOfDay(startedAt) < AUTO_STOP_MINUTE;
  const fileName = `${istDate(startedAt)}_${startedAt}_session.json`;
  const book: BarBook = new Map();
  const events: Event[] = [];
  const snapshots: (DeviceStats & { at: number })[] = [];
  const marketStatus: { at: number; status: Record<string, string> }[] = [];
  let messages = 0;
  let bytes = 0;
  let reconnects = 0;
  let lastTickAt: number | null = null;
  let connection: LiveConnection | null = null;
  let stopped = false;
  let backoffMs = 2_000;

  const note = (what: string): void => {
    events.push({ at: Date.now(), what });
    view();
  };
  const view = (): void =>
    onChange({
      running: !stopped,
      messages,
      bytes,
      reconnects,
      lastTickAt,
      instruments: keys.length,
      log: events.slice(-8),
    });

  const record = () => ({
    startedAt,
    socket: kind,
    instruments: keys,
    messages,
    bytes,
    reconnects,
    events,
    snapshots,
    marketStatus,
    bars: serialiseBook(book),
  });

  async function connect(): Promise<void> {
    if (stopped) return;
    try {
      connection = await source.connectLive(keys, {
        onTicks: (ticks) => {
          addTicks(book, ticks);
          lastTickAt = Date.now();
        },
        onMarketStatus: (status) => marketStatus.push({ at: Date.now(), status }),
        onMessageBytes: (n) => {
          messages += 1;
          bytes += n;
        },
        onClose: (detail) => {
          connection = null;
          note(`feed closed: ${detail}`);
          scheduleReconnect();
        },
      });
      backoffMs = 2_000;
      note('feed connected');
    } catch (e) {
      note(`connect failed: ${e instanceof Error ? e.message : 'error'}`);
      scheduleReconnect();
    }
  }

  function scheduleReconnect(): void {
    if (stopped) return;
    reconnects += 1;
    const wait = backoffMs;
    backoffMs = Math.min(backoffMs * 2, 60_000);
    setTimeout(() => void connect(), wait);
  }

  async function snapshot(): Promise<void> {
    const s = await DeviceProbe.stats().catch(() => null);
    if (s) snapshots.push({ at: Date.now(), ...s });
    await save('session', record(), fileName).catch(() => undefined);
    if (autoStop && istMinuteOfDay(Date.now()) >= AUTO_STOP_MINUTE && !stopped) await stop();
  }

  const onVisibility = (): void => note(`app ${document.visibilityState}`);
  document.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(() => void snapshot(), SNAPSHOT_MS);
  const ticker = setInterval(view, 2_000);

  async function stop(): Promise<void> {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    clearInterval(ticker);
    document.removeEventListener('visibilitychange', onVisibility);
    connection?.close();
    const s = await DeviceProbe.stats().catch(() => null);
    if (s) snapshots.push({ at: Date.now(), ...s });
    events.push({ at: Date.now(), what: 'stopped' });
    await save('session', { ...record(), stoppedAt: Date.now() }, fileName);
    view();
  }

  note(`starting with ${kind} socket`);
  void snapshot().then(() => connect());
  return { stop };
}
