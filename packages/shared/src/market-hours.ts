// Standard F&O trading hours, used only when nothing better is known: the provider's calendar
// failed ("unknown"), or the feed process has stopped reporting. Owner decision (29 Nov 2026):
// outside 09:15 to 15:30 IST, and at weekends, the market counts as shut. A holiday on a weekday
// is not known here, so the hours count as open then (a stale warning beats a silent price).
import type { MarketSession } from './market';
import { istDate, istInstant } from './time';

export const STANDARD_HOURS_IST = { opens: '09:15', closes: '15:30' } as const;

function isWeekend(date: string): boolean {
  const day = new Date(`${date}T12:00:00+05:30`).getUTCDay();
  return day === 0 || day === 6;
}

/** The standard session for an IST date: weekdays 09:15 to 15:30, closed at weekends. */
export function standardSession(date: string): MarketSession {
  if (isWeekend(date)) return { open: false, reason: 'weekend' };
  return {
    open: true,
    opensAt: istInstant(date, STANDARD_HOURS_IST.opens),
    closesAt: istInstant(date, STANDARD_HOURS_IST.closes),
  };
}

/** Is `now` inside the standard trading hours? */
export function withinStandardHours(now: number): boolean {
  const s = standardSession(istDate(now));
  return s.open && now >= s.opensAt && now <= s.closesAt;
}

/** The session to judge by: the calendar's answer, or the standard hours when it is unknown. */
export function knownSession(session: MarketSession | undefined, now: number): MarketSession {
  if (!session || (!session.open && session.reason === 'unknown')) {
    return standardSession(istDate(now));
  }
  return session;
}

/** When today's session shuts, for the feed's health report: null when it does not trade. */
export function sessionClosesAt(session: MarketSession | undefined, now: number): number | null {
  const known = knownSession(session, now);
  return known.open ? known.closesAt : null;
}

/**
 * Has the session in a feed report shut by `now`, though the feed may have stopped reporting?
 * Uses the closing time the report carried for today; for a report from an earlier day or
 * without one, the standard hours decide.
 */
export function shutSinceReport(
  entry: { closesAt?: number | null },
  reportedAt: number,
  now: number,
): boolean {
  const sameDay = istDate(reportedAt) === istDate(now);
  if (sameDay && typeof entry.closesAt === 'number') return now > entry.closesAt;
  if (sameDay && entry.closesAt === null) return true;
  return !withinStandardHours(now);
}
