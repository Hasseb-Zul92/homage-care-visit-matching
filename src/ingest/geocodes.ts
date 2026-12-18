import { existsSync, readFileSync } from "node:fs";
import type { GeoPoint } from "../models/shared.ts";

export interface Geocode {
  lat: number;
  lng: number;
  precision: "postal" | "street";
}

// Keyed by postal code.
export type GeocodeTable = Record<string, Geocode>;

export const GEOCODES_FILE = new URL("../../data/geocodes.json", import.meta.url);

export function loadGeocodes(): GeocodeTable {
  if (!existsSync(GEOCODES_FILE)) return {};
  return JSON.parse(readFileSync(GEOCODES_FILE, "utf8")) as GeocodeTable;
}

export function toGeoPoint(geocode: Geocode | undefined): GeoPoint | null {
  return geocode ? { type: "Point", coordinates: [geocode.lng, geocode.lat] } : null;
}
