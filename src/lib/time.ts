// Instants are stored in UTC. Singapore is a fixed UTC+8 with no daylight saving, so
// converting is plain arithmetic.

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function sgtToUtc(date: string, time: string): Date {
  const instant = new Date(`${date}T${time}:00+08:00`);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`Invalid SGT date/time: "${date} ${time}"`);
  }
  return instant;
}

// The UTC getters of the shifted date read as Singapore wall-clock time.
function asSgtWallClock(instant: Date): Date {
  return new Date(instant.getTime() + SGT_OFFSET_MS);
}

// 0 = Sunday ... 6 = Saturday
export function sgtDayOfWeek(instant: Date): number {
  return asSgtWallClock(instant).getUTCDay();
}

export function sgtDateString(instant: Date): string {
  return asSgtWallClock(instant).toISOString().slice(0, 10);
}

export function sgtTimeString(instant: Date): string {
  return asSgtWallClock(instant).toISOString().slice(11, 16);
}

export function toSgtIso(instant: Date): string {
  return `${asSgtWallClock(instant).toISOString().slice(0, 19)}+08:00`;
}

export function minutesBetween(startTime: string, endTime: string): number {
  const toMinutes = (clock: string) => {
    const [hours, minutes] = clock.split(":").map(Number);
    return hours! * 60 + minutes!;
  };
  return toMinutes(endTime) - toMinutes(startTime);
}

// "Wed 24 Nov 2027, 10:00-12:00 SGT"
export function formatSgtRange(start: Date, end: Date): string {
  const s = asSgtWallClock(start);
  const day = `${WEEKDAYS[s.getUTCDay()]} ${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} ${s.getUTCFullYear()}`;
  return `${day}, ${sgtTimeString(start)}-${sgtTimeString(end)} SGT`;
}
