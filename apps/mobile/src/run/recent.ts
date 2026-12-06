// The phone's read-only copy of the last five days of records (journal, fills, ledger), kept
// so the app can show recent results without a network. Refreshed from the server, which is
// the source of truth; never written to by anything else and never sent back.
import type { DataCache } from '@optiq/adapters';
import { recentRecordsResponseSchema, type RecentRecordsResponse } from '@optiq/shared';
import type { ApiResult } from '../api/client';

const KEY = 'run.recent.v1';

export type RecentCopy = { fetchedAt: string; records: RecentRecordsResponse };

export async function readRecent(storage: DataCache): Promise<RecentCopy | null> {
  const raw = await storage.read(KEY).catch(() => null);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { fetchedAt?: unknown; records?: unknown };
    const records = recentRecordsResponseSchema.safeParse(v.records);
    if (!records.success || typeof v.fetchedAt !== 'string') return null;
    return { fetchedAt: v.fetchedAt, records: records.data };
  } catch {
    return null;
  }
}

/** Fetches the last five days and replaces the copy. Offline: keeps the old copy. */
export async function refreshRecent(
  fetch: () => Promise<ApiResult<RecentRecordsResponse>>,
  storage: DataCache,
  now: number = Date.now(),
): Promise<RecentCopy | null> {
  const r = await fetch();
  if (!r.ok) return readRecent(storage);
  const copy = { fetchedAt: new Date(now).toISOString(), records: r.data };
  await storage.write(KEY, JSON.stringify(copy));
  return copy;
}
