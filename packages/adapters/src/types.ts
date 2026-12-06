// Vendor-neutral shapes the app sees. Nothing here names a provider: provider keys, URLs and
// message formats stay inside each provider's folder.

/** The app's HTTP client. On the phone it is Capacitor's native HTTP; in tests, a fake. */
export type Transport = {
  getJson: (url: string, headers: Record<string, string>) => Promise<HttpResult<unknown>>;
  getBytes: (url: string) => Promise<HttpResult<Uint8Array>>;
};

export type HttpResult<T> = { status: number; body: T | null };

/** A websocket as the adapter needs it, so the app can choose webview or native sockets. */
export type LiveSocket = {
  send: (data: Uint8Array) => void;
  close: () => void;
};

export type SocketEvents = {
  onOpen: () => void;
  onMessage: (data: Uint8Array) => void;
  /** detail never carries the URL, which holds a one-time access code. */
  onClose: (detail: string) => void;
};

export type OpenSocket = (url: string, events: SocketEvents) => LiveSocket;

export type IndexCode = 'NIFTY' | 'BANKNIFTY';
export type OptionType = 'CE' | 'PE';

/** An option contract. `key` is the app's own key, e.g. NIFTY:2026-12-08:24500:CE. */
export type OptionContract = {
  key: string;
  index: IndexCode;
  expiry: string;
  strikePaise: number;
  optionType: OptionType;
  lotSize: number;
  tickSizePaise: number;
  weekly: boolean | null;
};

/** One candle. `startMs` is the start of its minute (UTC epoch ms); prices in paise. */
export type Candle = {
  startMs: number;
  openPaise: number;
  highPaise: number;
  lowPaise: number;
  closePaise: number;
  volume: number;
  oi: number | null;
};

/** A live price update for one instrument. */
export type PriceTick = { key: string; ltpPaise: number; exchangeTs: number };

export type LiveEvents = {
  onTicks: (ticks: PriceTick[]) => void;
  /** First message of a session: whether each segment is open. */
  onMarketStatus: (status: Record<string, string>) => void;
  onMessageBytes: (bytes: number) => void;
  onClose: (detail: string) => void;
};

export type LiveConnection = {
  /** Adds instruments to the open connection. Unknown keys are ignored. */
  subscribe: (appKeys: readonly string[]) => void;
  /** Stops updates for instruments on the open connection. */
  unsubscribe: (appKeys: readonly string[]) => void;
  close: () => void;
};

/**
 * Plain storage the adapter may use for data that is not secret (the daily contract list).
 * Never the token: that lives only in the phone's secure store.
 */
export type DataCache = {
  read: (name: string) => Promise<string | null>;
  write: (name: string, value: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
  names: () => Promise<string[]>;
};

/** A failure the app can show and log. The message never holds a token or a URL. */
export class SourceError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}

export function spotKey(index: IndexCode): string {
  return `${index}:SPOT`;
}

export function optionKey(
  index: IndexCode,
  expiry: string,
  strikePaise: number,
  type: OptionType,
): string {
  const rupees =
    strikePaise % 100 === 0 ? String(strikePaise / 100) : (strikePaise / 100).toFixed(2);
  return `${index}:${expiry}:${rupees}:${type}`;
}

export const toPaise = (rupees: number): number => Math.round(rupees * 100);
