import { describe, expect, it } from 'vitest';
import { memoryCache } from '../market/cache';
import { readRecent, refreshRecent } from './recent';

const records = {
  since: '2026-12-02T00:00:00.000Z',
  events: [
    {
      instanceId: 'r',
      seq: 1,
      type: 'command',
      payload: {},
      createdAt: '2026-12-07T04:00:00.000Z',
    },
  ],
  fills: [],
  ledger: [],
};

describe('five-day copy', () => {
  it('keeps the last copy when offline and replaces it when online', async () => {
    const storage = memoryCache();
    expect(await readRecent(storage)).toBeNull();
    const first = await refreshRecent(async () => ({ ok: true, data: records }), storage, 1);
    expect(first?.records.events).toHaveLength(1);
    const offline = await refreshRecent(
      async () => ({ ok: false, status: 0, error: 'offline' }),
      storage,
      2,
    );
    expect(offline?.fetchedAt).toBe(first?.fetchedAt);
  });
});
