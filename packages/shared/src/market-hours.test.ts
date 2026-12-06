import { describe, expect, it } from 'vitest';
import {
  knownSession,
  shutSinceReport,
  standardSession,
  withinStandardHours,
} from './market-hours';

const at = (iso: string): number => Date.parse(iso);

describe('standard trading hours', () => {
  it('opens at 09:15 and shuts at 15:30 IST on weekdays', () => {
    expect(withinStandardHours(at('2026-12-01T03:44:59Z'))).toBe(false); // 09:14:59
    expect(withinStandardHours(at('2026-12-01T03:45:00Z'))).toBe(true); // 09:15
    expect(withinStandardHours(at('2026-12-01T10:00:00Z'))).toBe(true); // 15:30
    expect(withinStandardHours(at('2026-12-01T10:00:01Z'))).toBe(false);
    expect(withinStandardHours(at('2026-12-01T11:38:00Z'))).toBe(false); // 17:08
  });

  it('is shut at weekends', () => {
    expect(standardSession('2026-12-05')).toEqual({ open: false, reason: 'weekend' });
    expect(withinStandardHours(at('2026-12-06T06:00:00Z'))).toBe(false);
  });

  it('keeps a known calendar answer and replaces an unknown one', () => {
    const holiday = { open: false, reason: 'holiday' } as const;
    const now = at('2026-12-01T06:00:00Z');
    expect(knownSession(holiday, now)).toBe(holiday);
    expect(knownSession({ open: false, reason: 'unknown' }, now)).toEqual(
      standardSession('2026-12-01'),
    );
    expect(knownSession(undefined, now).open).toBe(true);
  });
});

describe('shutSinceReport', () => {
  const reported = at('2026-12-01T06:28:00Z'); // Tue 11:58 IST
  const closes = at('2026-12-01T10:00:00Z'); // 15:30 IST
  it("uses today's closing time from the report", () => {
    expect(shutSinceReport({ closesAt: closes }, reported, closes)).toBe(false);
    expect(shutSinceReport({ closesAt: closes }, reported, closes + 1)).toBe(true);
    // A replay session that runs late stays open past 15:30.
    const late = at('2026-12-01T16:00:00Z');
    expect(shutSinceReport({ closesAt: late }, reported, at('2026-12-01T11:38:00Z'))).toBe(false);
  });

  it('counts a day with no session as shut, and uses the standard hours on a later day', () => {
    expect(shutSinceReport({ closesAt: null }, reported, reported + 60_000)).toBe(true);
    const nextMorning = at('2026-12-02T04:30:00Z'); // Wed 10:00 IST
    expect(shutSinceReport({ closesAt: closes }, reported, nextMorning)).toBe(false);
    expect(shutSinceReport({}, reported, at('2026-12-01T11:38:00Z'))).toBe(true);
  });
});
