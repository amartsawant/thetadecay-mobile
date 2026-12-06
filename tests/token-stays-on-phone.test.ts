// Mobile hard rule: the user's market-data token stays on the phone. The only request that
// describes the data connection accepts a source id and an expiry date, nothing else.
import { dataConnectionRequestSchema } from '../packages/shared/src/api/mobile-auth';
import { describe, expect, it } from 'vitest';

describe('the data token never reaches the server', () => {
  it('the data-connection request has only a source and an expiry date', () => {
    expect(Object.keys(dataConnectionRequestSchema.shape).sort()).toEqual(['expiresOn', 'source']);
  });

  it('the data-connection request refuses any extra field', () => {
    const base = { source: 'primary', expiresOn: '2027-12-06' };
    expect(dataConnectionRequestSchema.safeParse(base).success).toBe(true);
    for (const field of ['token', 'accessToken', 'access_token', 'apiKey', 'secret']) {
      expect(dataConnectionRequestSchema.safeParse({ ...base, [field]: 'x' }).success).toBe(false);
    }
  });
});
