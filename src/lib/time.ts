// Time helpers.
//
// Every instant is stored in MongoDB as a UTC Date. The business, however, thinks in
// Singapore time (SGT). Singapore has a fixed UTC+8 offset and no daylight saving, so we
// can convert with plain arithmetic and do not need a timezone library.

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-12-01" + "08:00" (SGT wall clock) -> the UTC instant. */
export function sgtToUtc(date: string, time: string): Date {
  const instant = new Date(`${date}T${time}:00+08:00`);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`Invalid SGT date/time: "${date} ${time}"`);
  }
  return instant;
}

// Shift the instant by +8h; the *UTC* getters of the result then read as SGT wall clock.
function asSgtWallClock(instant: Date): Date {
  return new Date(instant.getTime() + SGT_OFFSET_MS);
}

/** Day of week in Singapore: 0 = Sunday ... 6 = Saturday (same convention as Date#getDay). */
export function sgtDayOfWeek(instant: Date): number {
  return asSgtWallClock(instant).getUTCDay();
}

/** Calendar date in Singapore as "YYYY-MM-DD". */
export function sgtDateString(instant: Date): string {
  return asSgtWallClock(instant).toISOString().slice(0, 10);
}

/** Time of day in Singapore as "HH:MM". */
export function sgtTimeString(instant: Date): string {
  return asSgtWallClock(instant).toISOString().slice(11, 16);
}

/** Human readable, e.g. "Wed 24 Nov 2027, 10:00-12:00 SGT". */
export function formatSgtRange(start: Date, end: Date): string {
  const s = asSgtWallClock(start);
  const day = `${WEEKDAYS[s.getUTCDay()]} ${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} ${s.getUTCFullYear()}`;
  return `${day}, ${sgtTimeString(start)}-${sgtTimeString(end)} SGT`;
}
