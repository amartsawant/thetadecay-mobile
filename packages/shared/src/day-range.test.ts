import { describe, expect, it } from 'vitest';
import { nextDayRange } from './day-range';
import { istInstant } from './time';

const at = (time: string, date = '2026-12-01'): number => istInstant(date, time);

describe('day range', () => {
  it('starts at the first tick and widens with later ones', () => {
    let r = nextDayRange(undefined, { ltpPaise: 100, exchangeTs: at('09:15') });
    r = nextDayRange(r, { ltpPaise: 120, exchangeTs: at('10:00') });
    r = nextDayRange(r, { ltpPaise: 90, exchangeTs: at('11:00') });
    r = nextDayRange(r, { ltpPaise: 105, exchangeTs: at('12:00') });
    expect(r).toMatchObject({ date: '2026-12-01', openPaise: 100, highPaise: 120, lowPaise: 90 });
    expect(r.fromTs).toBe(at('09:15'));
    expect(r.lastTs).toBe(at('12:00'));
  });

  it('starts again on a new day and ignores older ticks', () => {
    const day1 = nextDayRange(undefined, { ltpPaise: 100, exchangeTs: at('15:29') });
    const day2 = nextDayRange(day1, { ltpPaise: 130, exchangeTs: at('09:15', '2026-12-02') });
    expect(day2).toMatchObject({
      date: '2026-12-02',
      openPaise: 130,
      highPaise: 130,
      lowPaise: 130,
    });
    expect(nextDayRange(day2, { ltpPaise: 50, exchangeTs: at('15:00') })).toBe(day2);
  });

  it('takes the provider’s session figures over its own, whenever the feed started', () => {
    const own = nextDayRange(undefined, { ltpPaise: 100, exchangeTs: at('11:50') });
    const r = nextDayRange(own, {
      ltpPaise: 101,
      exchangeTs: at('11:51'),
      day: { openPaise: 95, highPaise: 130, lowPaise: 80 },
    });
    expect(r).toMatchObject({ openPaise: 95, highPaise: 130, lowPaise: 80, source: 'provider' });
    // Later ticks without figures still widen it.
    expect(nextDayRange(r, { ltpPaise: 135, exchangeTs: at('12:00') }).highPaise).toBe(135);
  });
});
