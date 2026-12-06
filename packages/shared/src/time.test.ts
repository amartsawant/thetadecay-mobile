import { describe, expect, it } from 'vitest';
import { istDate, istInstant, istTime } from './time';

describe('IST helpers', () => {
  it('rolls the date over at IST midnight, not UTC midnight', () => {
    // 18:29:59 UTC is 23:59:59 IST; one second later it is the next IST day.
    expect(istDate(Date.parse('2026-12-01T18:29:59Z'))).toBe('2026-12-01');
    expect(istDate(Date.parse('2026-12-01T18:30:00Z'))).toBe('2026-12-02');
  });

  it('round-trips a market time', () => {
    const open = istInstant('2026-12-01', '09:15');
    expect(new Date(open).toISOString()).toBe('2026-12-01T03:45:00.000Z');
    expect(istTime(open)).toBe('09:15');
    expect(istDate(open)).toBe('2026-12-01');
  });
});
