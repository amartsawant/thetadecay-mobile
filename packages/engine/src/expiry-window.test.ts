// Monthly days-to-expiry legs: which expiry fits today, the next window when none does, and the
// opt-in fallback to the nearest monthly expiry.
import { describe, expect, it } from 'vitest';
import { nextEntryWindow, selectExpiry } from './strikes';
import type { ExpiryListing } from './types';

const listing = (date: string): ExpiryListing => ({ date, lotSize: 75, strikesPaise: [100] });
// Weeklies in December, then monthlies on 29 Dec and 25 Jan (like NIFTY on 29 Nov 2026).
const EXPIRIES = ['2026-12-01', '2026-12-08', '2026-12-29', '2027-01-25'].map(listing);
const TODAY = '2026-11-29';
const DTE = { kind: 'monthly_dte', minDays: 40, maxDays: 50 } as const;

describe('monthly_dte', () => {
  it('waits when no monthly is 40 to 50 days away', () => {
    expect(selectExpiry(EXPIRIES, DTE, TODAY)).toBeUndefined();
  });
  it('gives the next window: 25 Jan can enter from 6 Dec to 16 Dec', () => {
    expect(nextEntryWindow(EXPIRIES, DTE, TODAY)).toEqual({
      expiry: '2027-01-25',
      opensOn: '2026-12-06',
      closesOn: '2026-12-16',
    });
  });
  it('fits inside the window', () => {
    expect(selectExpiry(EXPIRIES, DTE, '2026-12-10')?.date).toBe('2027-01-25');
  });
  it('with ifNoneFits nearest, takes the monthly closest to the window', () => {
    // 29 Dec is 30 days (10 short), 25 Jan is 57 days (7 over): 25 Jan is nearer.
    expect(selectExpiry(EXPIRIES, { ...DTE, ifNoneFits: 'nearest' }, TODAY)?.date).toBe(
      '2027-01-25',
    );
    // On 23 Nov: 36 days (4 short) against 63 days (13 over).
    expect(selectExpiry(EXPIRIES, { ...DTE, ifNoneFits: 'nearest' }, '2026-11-23')?.date).toBe(
      '2026-12-29',
    );
  });
  it('has no next window for other selectors', () => {
    expect(nextEntryWindow(EXPIRIES, { kind: 'monthly' }, TODAY)).toBeUndefined();
  });
});
