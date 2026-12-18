const EARTH_RADIUS_KM = 6371;

// Straight-line distance between two [longitude, latitude] points.
export function haversineKm(from: [number, number], to: [number, number]): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const [fromLng, fromLat] = from;
  const [toLng, toLat] = to;
  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(fromLat)) * Math.cos(toRadians(toLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

// End times are exclusive, so back-to-back slots do not overlap.
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export interface Rankable {
  code: string;
  pastVisits: number;
  distanceKm: number | null;
}

// More past visits first, then nearer, then code so the order is always the same.
export function compareMatches(a: Rankable, b: Rankable): number {
  if (a.pastVisits !== b.pastVisits) return b.pastVisits - a.pastVisits;
  const aDistance = a.distanceKm ?? Infinity;
  const bDistance = b.distanceKm ?? Infinity;
  if (aDistance !== bDistance) return aDistance - bDistance;
  return a.code.localeCompare(b.code, "en", { numeric: true });
}
