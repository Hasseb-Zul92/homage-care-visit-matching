// Pure parsers that turn the free-text cells of the source documents into typed values.
// Each one throws on input it does not understand: a loud failure at load time is better
// than silently storing garbage that later produces wrong matches.

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/**
 * Canonical form used wherever two free-text values must be compared (service names,
 * languages, person names): trimmed, lower-cased, inner whitespace collapsed.
 * The source data needs this: CPs list "Wound Dressing" while CRs ask for "Wound dressing".
 */
export function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** "A, B , C" -> ["A", "B", "C"] */
export function parseList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/** A comma separated list reduced to unique canonical keys. */
export function parseKeyList(value: string): string[] {
  return [...new Set(parseList(value).map(normalizeKey))];
}

/** The documents use an em dash for "no value". */
export function parseOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "—" || trimmed === "-" ? null : trimmed;
}

function dayIndex(name: string): number {
  const index = DAY_NAMES.indexOf(normalizeKey(name));
  if (index === -1) throw new Error(`Unknown day of week: "${name}"`);
  return index;
}

/**
 * Days of week as numbers, 0 = Sunday ... 6 = Saturday.
 * Accepts a list ("Monday, Wednesday") and/or ranges ("Monday to Sunday").
 */
export function parseDays(value: string): number[] {
  const days = new Set<number>();
  for (const part of parseList(value)) {
    const range = /^(\w+)\s+to\s+(\w+)$/i.exec(part);
    if (!range) {
      days.add(dayIndex(part));
      continue;
    }
    // Walk forward from the first day to the last, wrapping around the week.
    const from = dayIndex(range[1]!);
    const to = dayIndex(range[2]!);
    for (let day = from; ; day = (day + 1) % 7) {
      days.add(day);
      if (day === to) break;
    }
  }
  return [...days].sort((a, b) => a - b);
}

/** "8:30 AM" -> 510 (minutes after midnight). */
export function parseClockTime(value: string): number {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(value.trim());
  if (!match) throw new Error(`Unrecognised time: "${value}"`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) throw new Error(`Unrecognised time: "${value}"`);
  const isPm = match[3]!.toUpperCase() === "PM";
  return (hour % 12) * 60 + minute + (isPm ? 12 * 60 : 0);
}

/** 510 -> "08:30" */
function toClockString(minutes: number): string {
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mins = String(minutes % 60).padStart(2, "0");
  return `${hours}:${mins}`;
}

/**
 * "8:00 AM – 9:00 AM" -> { startTime: "08:00", endTime: "09:00" } (24 hour clock).
 * The documents mix en dashes and plain hyphens as the separator, so accept both.
 */
export function parseTimeWindow(value: string): { startTime: string; endTime: string } {
  const parts = value.split(/\s+[–—-]\s+/);
  if (parts.length !== 2) throw new Error(`Unrecognised time window: "${value}"`);
  const startMinute = parseClockTime(parts[0]!);
  const endMinute = parseClockTime(parts[1]!);
  if (endMinute <= startMinute) throw new Error(`Time window ends before it starts: "${value}"`);
  return { startTime: toClockString(startMinute), endTime: toClockString(endMinute) };
}

/** "14 March 1941" -> "1941-03-14". Calendar dates are kept as ISO strings, not instants. */
export function parseLongDate(value: string): string {
  const match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value.trim());
  const month = match ? MONTH_NAMES.indexOf(match[2]!.toLowerCase()) : -1;
  if (!match || month === -1) throw new Error(`Unrecognised date: "${value}"`);
  const day = Number(match[1]);
  const iso = `${match[3]}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  // Round-trip through Date to reject impossible dates such as 31 February.
  const check = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || check.getUTCDate() !== day) {
    throw new Error(`Unrecognised date: "${value}"`);
  }
  return iso;
}

/** "CP 1 — Nurul Huda binte Ismail" -> { number: 1, name: "Nurul Huda binte Ismail" } */
export function parseHeading(heading: string, prefix: string): { number: number; name: string } {
  const match = new RegExp(`^${prefix}\\s+(\\d+)\\s+[—–-]\\s+(.+)$`).exec(heading.trim());
  if (!match) throw new Error(`Unrecognised heading: "${heading}"`);
  return { number: Number(match[1]), name: match[2]!.trim() };
}

/** "Tan Mei Ling (Daughter)" -> { name: "Tan Mei Ling", relationship: "Daughter" } */
export function parseNextOfKin(value: string): { name: string; relationship: string | null } {
  const match = /^(.+?)\s*\((.+)\)$/.exec(value.trim());
  return match
    ? { name: match[1]!.trim(), relationship: match[2]!.trim() }
    : { name: value.trim(), relationship: null };
}

/** "Pineapple Care" -> "pineapple-care" */
export function slugify(value: string): string {
  return normalizeKey(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
