// India time helpers. Times are kept as UTC epoch ms and shown in IST (UTC+05:30).
const IST_OFFSET_MS = 330 * 60_000;

export function istDate(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istTime(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(11, 19);
}

/** Minutes since IST midnight. */
export function istMinuteOfDay(ms: number): number {
  return Math.floor(((ms + IST_OFFSET_MS) % 86_400_000) / 60_000);
}

/** The start of the minute containing `ms`. */
export const minuteStart = (ms: number): number => ms - (ms % 60_000);

/** Weekdays before `date` (YYYY-MM-DD), newest first. Holidays are not removed. */
export function weekdaysBefore(date: string, count: number): string[] {
  const out: string[] = [];
  let ms = Date.parse(`${date}T12:00:00Z`);
  while (out.length < count) {
    ms -= 86_400_000;
    const day = new Date(ms).getUTCDay();
    if (day !== 0 && day !== 6) out.push(new Date(ms).toISOString().slice(0, 10));
  }
  return out;
}

/** 9:15 to 15:29 IST: the 375 one-minute candles of a normal session. */
export const SESSION_FIRST_MINUTE = 9 * 60 + 15;
export const SESSION_LAST_MINUTE = 15 * 60 + 29;
export const SESSION_MINUTES = SESSION_LAST_MINUTE - SESSION_FIRST_MINUTE + 1;
