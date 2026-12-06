// Two ways to open the live feed socket, so Phase 0 can compare them: the webview's own
// WebSocket, and a native one (OkHttp) through the bundled plugin. The feed URL redirects,
// and whether the webview follows that redirect is one of the things Phase 0 checks.
import type { OpenSocket } from '@optiq/adapters';
import { DeviceProbe, fromBase64, toBase64, type SocketEvent } from './native';

export type SocketKind = 'webview' | 'native';

export const openWebviewSocket: OpenSocket = (url, events) => {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  let closed = false;
  const once = (detail: string): void => {
    if (closed) return;
    closed = true;
    events.onClose(detail);
  };
  ws.onopen = () => events.onOpen();
  ws.onmessage = (e: MessageEvent) => {
    if (e.data instanceof ArrayBuffer) events.onMessage(new Uint8Array(e.data));
  };
  ws.onerror = () => once('connection error');
  ws.onclose = (e) => once(`closed (code ${e.code})`);
  return { send: (d) => ws.send(d), close: () => ws.close() };
};

let nextSocket = 0;

export const openNativeSocket: OpenSocket = (url, events) => {
  nextSocket += 1;
  const id = `s${Date.now()}-${nextSocket}`;
  let open = false;
  const handle = DeviceProbe.addListener('socket', (e: SocketEvent) => {
    if (e.id !== id) return;
    if (e.type === 'open') {
      open = true;
      events.onOpen();
    } else if (e.type === 'message') events.onMessage(fromBase64(e.base64));
    else {
      events.onClose(e.detail);
      void handle.then((h) => h.remove());
    }
  });
  void handle
    .then(() => DeviceProbe.socketOpen({ id, url }))
    .catch(() => events.onClose('native socket failed to start'));
  return {
    send: (d) => {
      if (open) void DeviceProbe.socketSend({ id, base64: toBase64(d) });
    },
    close: () => void DeviceProbe.socketClose({ id }),
  };
};

export const socketFor = (kind: SocketKind): OpenSocket =>
  kind === 'native' ? openNativeSocket : openWebviewSocket;
