// India time helpers. Times are stored as UTC epoch milliseconds; trading days, expiries and
// market hours are Indian (IST, UTC+05:30, no daylight saving).
const dateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** The IST calendar date of an instant, as YYYY-MM-DD. */
export function istDate(ms: number): string {
  return dateFmt.format(new Date(ms));
}

/** The IST wall-clock time of an instant, as HH:MM. */
export function istTime(ms: number): string {
  return timeFmt.format(new Date(ms));
}

/** The instant for an IST date and HH:MM time. */
export function istInstant(date: string, hhmm: string): number {
  return Date.parse(`${date}T${hhmm}:00+05:30`);
}
