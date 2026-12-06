import { describe, expect, it } from 'vitest';
import { addTicks, serialiseBook, type BarBook } from './minute-bars';
import { istTime, weekdaysBefore } from './time';

describe('minute bars', () => {
  it('groups ticks by exchange minute and keeps open, high, low and close', () => {
    const book: BarBook = new Map();
    const t0 = Date.parse('2026-12-07T04:00:00Z'); // 9:30 IST
    addTicks(book, [
      { key: 'K', ltpPaise: 100, exchangeTs: t0 + 1_000 },
      { key: 'K', ltpPaise: 105, exchangeTs: t0 + 20_000 },
      { key: 'K', ltpPaise: 98, exchangeTs: t0 + 40_000 },
      { key: 'K', ltpPaise: 101, exchangeTs: t0 + 59_999 },
      { key: 'K', ltpPaise: 102, exchangeTs: t0 + 60_000 },
    ]);
    expect(serialiseBook(book)).toEqual({
      K: [
        [t0, 100, 105, 98, 101, 4],
        [t0 + 60_000, 102, 102, 102, 102, 1],
      ],
    });
    expect(istTime(t0)).toBe('09:30:00');
  });
});

describe('weekdaysBefore', () => {
  it('skips weekends', () => {
    expect(weekdaysBefore('2026-12-07', 3)).toEqual(['2026-12-04', '2026-12-03', '2026-12-02']);
  });
});
