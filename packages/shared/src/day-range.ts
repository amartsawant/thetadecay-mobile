// An index's open, high and low for one trading session. The provider's own figures for the
// session are used when a tick carries them (source 'provider': the whole day, whenever the
// feed started). Otherwise the feed builds the range from the ticks it sees (source 'feed'),
// and `fromTs`, the first of them, says from when it counts.
import { z } from 'zod';
import type { Tick } from './market';
import { istDate } from './time';

export const dayRangeSchema = z.object({
  /** The IST trading date the range belongs to. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  openPaise: z.number().int(),
  highPaise: z.number().int(),
  lowPaise: z.number().int(),
  /** Exchange time of the first and latest ticks counted. */
  fromTs: z.number().int(),
  lastTs: z.number().int(),
  source: z.enum(['provider', 'feed']).default('feed'),
});
export type DayRange = z.infer<typeof dayRangeSchema>;

/** The range after one more tick. A tick from an earlier day than the range is ignored. */
export function nextDayRange(
  prev: DayRange | undefined,
  tick: Pick<Tick, 'ltpPaise' | 'exchangeTs' | 'day'>,
): DayRange {
  const date = istDate(tick.exchangeTs);
  const p = tick.ltpPaise;
  const newDay = !prev || date > prev.date;
  if (!newDay && (date < prev.date || tick.exchangeTs < prev.lastTs)) return prev;
  const day = tick.day;
  if (day && day.highPaise >= day.lowPaise && day.lowPaise > 0) {
    // The provider's session figures, widened by the last price in case they lag a tick.
    return {
      date,
      openPaise: day.openPaise,
      highPaise: Math.max(day.highPaise, p),
      lowPaise: Math.min(day.lowPaise, p),
      fromTs: newDay ? tick.exchangeTs : prev.fromTs,
      lastTs: tick.exchangeTs,
      source: 'provider',
    };
  }
  if (newDay) {
    return {
      date,
      openPaise: p,
      highPaise: p,
      lowPaise: p,
      fromTs: tick.exchangeTs,
      lastTs: tick.exchangeTs,
      source: 'feed',
    };
  }
  return {
    ...prev,
    highPaise: Math.max(prev.highPaise, p),
    lowPaise: Math.min(prev.lowPaise, p),
    lastTs: tick.exchangeTs,
  };
}
