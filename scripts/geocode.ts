// Looks up any address missing from data/geocodes.json on OpenStreetMap and saves it.

import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { GEOCODES_FILE, loadGeocodes } from "../src/ingest/geocodes.ts";
import type { Geocode } from "../src/ingest/geocodes.ts";
import { parseDocs } from "../src/ingest/parseDocs.ts";
import { readSourceDocs } from "../src/ingest/readDocs.ts";

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
const REQUEST_GAP_MS = 1100; // the service allows one request per second

async function search(params: Record<string, string>): Promise<{ lat: number; lng: number } | null> {
  const query = new URLSearchParams({ ...params, countrycodes: "sg", format: "json", limit: "1" });
  const response = await fetch(`${ENDPOINT}?${query}`, {
    headers: { "User-Agent": "care-matching-case-study/1.0" },
  });
  await sleep(REQUEST_GAP_MS);
  if (!response.ok) throw new Error(`Geocoder answered ${response.status}`);
  const [hit] = (await response.json()) as { lat: string; lon: string }[];
  return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
}

const docs = parseDocs(readSourceDocs());
const addresses = [...docs.careProfessionals, ...docs.careRecipients].map((person) => person.address);
const table = loadGeocodes();

for (const address of addresses) {
  if (table[address.postalCode]) continue;

  let found: Geocode | null = null;
  const byPostalCode = await search({ postalcode: address.postalCode });
  if (byPostalCode) {
    found = { ...byPostalCode, precision: "postal" };
  } else {
    const byStreet =
      (await search({ q: `${address.block} ${address.street}, Singapore` })) ??
      (await search({ q: `${address.street}, Singapore` }));
    if (byStreet) found = { ...byStreet, precision: "street" };
  }

  if (found) {
    table[address.postalCode] = found;
    console.log(`${address.postalCode}: ${found.lat}, ${found.lng} (${found.precision})`);
  } else {
    console.warn(`${address.postalCode}: not found`);
  }
}

const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
mkdirSync(new URL(".", GEOCODES_FILE), { recursive: true });
writeFileSync(GEOCODES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
