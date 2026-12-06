// The record outbox: every change the runner makes is saved on the phone first, then sent to
// the server in order. If the network drops, changes wait here and go out in the same order
// when it is back; a restart picks them up from storage. The server skips a change it already
// has, so sending one twice is harmless. Saved in the webview's IndexedDB (not secret data;
// the token is never here).
import type { DataCache } from '@optiq/adapters';
import type { RecordChange, RecordsRequest, RecordsResponse } from '@optiq/shared';
import { recordChangeSchema } from '@optiq/shared';
import { z } from 'zod';

const KEY = 'run.outbox.v1';
/** Changes per request, under the server's limit. */
const BATCH = 25;

export type SendResult =
  { ok: true; data: RecordsResponse } | { ok: false; status: number; error: string };

export type FlushOutcome =
  | { kind: 'sent'; count: number }
  | { kind: 'empty' }
  | { kind: 'offline' }
  /** The server holds something else for a run: reload it from the server. */
  | { kind: 'resync'; error: string }
  | { kind: 'lease_lost' };

export type Outbox = Awaited<ReturnType<typeof openOutbox>>;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function openOutbox(storage: DataCache) {
  let queue: RecordChange[] = [];
  const raw = await storage.read(KEY).catch(() => null);
  if (raw) {
    const parsed = z.array(recordChangeSchema).safeParse(JSON.parse(raw) as unknown);
    if (parsed.success) queue = parsed.data;
  }
  const persist = (): Promise<void> => storage.write(KEY, JSON.stringify(queue));
  let flushing: Promise<FlushOutcome> | null = null;

  async function flushOnce(
    send: (req: RecordsRequest) => Promise<SendResult>,
    leaseId: string,
  ): Promise<FlushOutcome> {
    let count = 0;
    while (queue.length) {
      const changes = queue.slice(0, BATCH);
      const res = await send({ leaseId, changes });
      if (!res.ok) {
        if (res.status === 0 || res.status >= 500) return { kind: 'offline' };
        if (res.error === 'lease_lost') return { kind: 'lease_lost' };
        return { kind: 'resync', error: res.error };
      }
      queue = queue.slice(changes.length);
      await persist();
      count += changes.length;
    }
    return count ? { kind: 'sent', count } : { kind: 'empty' };
  }

  return {
    /** Saves a change; it is on the phone before this resolves. */
    async push(change: RecordChange): Promise<void> {
      queue.push(change);
      await persist();
    },
    pending: (): readonly RecordChange[] => queue,
    /** Sends everything waiting, in order. One flush at a time. */
    flush(
      send: (req: RecordsRequest) => Promise<SendResult>,
      leaseId: string,
    ): Promise<FlushOutcome> {
      flushing ??= flushOnce(send, leaseId).finally(() => {
        flushing = null;
      });
      return flushing;
    },
    /** Drops what is waiting for one run (the server's copy wins after a conflict). */
    async dropRun(runId: string): Promise<void> {
      queue = queue.filter((c) => c.instanceId !== runId);
      await persist();
    },
    async clear(): Promise<void> {
      queue = [];
      await persist();
    },
  };
}
